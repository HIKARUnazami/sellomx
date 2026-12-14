import crypto from 'node:crypto';
import Fastify, { FastifyReply, FastifyRequest } from 'fastify';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import { ulid } from 'ulid';
import { z } from 'zod';
import { config } from './config';
import {
  SERVER_PUBLIC_KEY_PEM,
  deriveEphemeralCommitment,
  generateNonceHex,
  hashDuressPin,
  saltedIdentityHash,
  sha256Hex,
  signLedgerBlock,
  verifyColdKeySignature,
  verifyDuressPin,
} from './crypto';
import { appendLedgerBlockInTx, db, verifyLedgerIntegrity } from './db';
import { createPeyPush, createPeyQr, verifyPeyWebhook } from './peyClient';
import { SECTOR_POLICIES, getSectorPolicy } from './policies';

const app = Fastify({
  logger: {
    redact: [
      'req.headers.authorization',
      'req.body.alias',
      'req.body.ownerAlias',
      'req.body.duressPin',
      'req.body.duressCheckPin',
      'req.body.phone',
      'req.body.phoneNumber',
      'req.body.passphrase',
    ],
  },
});

// Captura de rawBody para verificación criptográfica exacta de Standard Webhooks
app.addContentTypeParser('application/json', { parseAs: 'string' }, (req, body, done) => {
  try {
    const raw = typeof body === 'string' ? body : body.toString('utf8');
    (req as unknown as { rawBody: string }).rawBody = raw;
    done(null, raw ? JSON.parse(raw) : {});
  } catch (err) {
    done(err as Error, undefined);
  }
});

// Clientes SSE conectados (arquitectura push-only: cero polling repetitivo)
type SseClient = { id: string; reply: FastifyReply };
const sseClients = new Map<string, SseClient>();

function broadcastSse(event: string, data: unknown) {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const [id, client] of sseClients.entries()) {
    try {
      client.reply.raw.write(payload);
    } catch {
      sseClients.delete(id);
    }
  }
}

interface PairedTerminalRow {
  terminal_id: string;
  session_id: string;
  terminal_label: string;
  status: string;
  expires_at: number;
}

function extractBearerCredential(request: FastifyRequest): string | null {
  const auth = request.headers.authorization;
  if (!auth || typeof auth !== 'string') return null;
  const match = auth.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

function getTerminalByCredential(credential: string): PairedTerminalRow | undefined {
  const hash = sha256Hex(credential);
  return db
    .prepare('SELECT terminal_id, session_id, terminal_label, status, expires_at FROM paired_terminals WHERE credential_hash = ?')
    .get(hash) as PairedTerminalRow | undefined;
}

function rejectIfFieldTerminal(request: FastifyRequest, reply: FastifyReply): boolean {
  const cred = extractBearerCredential(request);
  if (!cred) return false;
  reply.code(403).send({
    error: 'Acceso denegado: una terminal delegada de calle no puede ejecutar acciones administrativas.',
  });
  return true;
}

function isNonceAlreadyUsed(nonce: string): boolean {
  const row = db.prepare('SELECT nonce FROM signed_action_nonces WHERE nonce = ?').get(nonce);
  return Boolean(row);
}

function formatCdmxTimestamp(unixSec: number): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Mexico_City',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(new Date(unixSec * 1000));
  const map: Record<string, string> = {};
  for (const p of parts) map[p.type] = p.value;
  return `${map.year}-${map.month}-${map.day} ${map.hour}:${map.minute}:${map.second}`;
}

function sanitizeCsvCell(val: unknown): string {
  const raw = val === null || val === undefined ? '' : String(val);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

async function setup() {
  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:', 'blob:'],
        connectSrc: ["'self'"],
        frameAncestors: ["'none'"],
      },
    },
    hsts: { maxAge: 31536000, includeSubDomains: true },
    frameguard: { action: 'deny' },
    noSniff: true,
    referrerPolicy: { policy: 'no-referrer' },
  });

  await app.register(cors, {
    origin: config.allowedOrigins.includes('*') ? true : config.allowedOrigins,
  });

  await app.register(rateLimit, {
    max: config.rateLimitMax,
    timeWindow: '1 minute',
  });

  // 1. Salud, llave pública Ed25519 del servidor y estado de cumplimiento
  app.get('/api/health', async () => {
    const integrity = verifyLedgerIntegrity();
    return {
      ok: true,
      service: 'SelloMX Backend',
      version: '1.0.0',
      mode: config.peyApiKey && !config.peyApiKey.startsWith('reemplaza_') ? 'PEY_PRODUCTION' : 'LOCAL_SIMULATION',
      serverPublicKeyPem: SERVER_PUBLIC_KEY_PEM,
      ledgerIntegrity: integrity,
    };
  });

  // CMP-01: Catálogo de políticas inmutables por giro comercial
  app.get('/api/policies/sectors', async () => {
    return { sectors: SECTOR_POLICIES };
  });

  // 2. Stream SSE en tiempo real para notificaciones de webhooks, Kill-Switch y recuperación
  app.get('/api/events', async (request, reply) => {
    const reqOrigin = typeof request.headers.origin === 'string' ? request.headers.origin : '';
    const allowAll = config.allowedOrigins.includes('*');
    const corsOrigin = allowAll
      ? reqOrigin || '*'
      : config.allowedOrigins.includes(reqOrigin)
      ? reqOrigin
      : config.allowedOrigins[0] || '';

    const sseHeaders: Record<string, string> = {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-store',
      Connection: 'keep-alive',
    };
    if (corsOrigin) {
      sseHeaders['Access-Control-Allow-Origin'] = corsOrigin;
      sseHeaders['Vary'] = 'Origin';
    }

    reply.raw.writeHead(200, sseHeaders);
    const clientId = ulid();
    sseClients.set(clientId, { id: clientId, reply });
    reply.raw.write(`event: connected\ndata: ${JSON.stringify({ clientId })}\n\n`);

    request.raw.on('close', () => {
      sseClients.delete(clientId);
    });
    return reply;
  });

  // 3. Crear sesión efímera ligada a Llave Fría Local (la llave privada fría NUNCA llega aquí)
  const createSessionSchema = z.object({
    alias: z.string().min(4).max(32),
    aliasLabel: z.string().min(2).max(40),
    coldPubKeyJwk: z.record(z.unknown()),
    guardianPubKeyJwk: z.record(z.unknown()).optional(),
    sectorId: z.string().min(3).max(32).optional(),
    duressPin: z.string().min(4).max(12),
    maxTxAmountMxn: z.number().positive().max(8000).optional(),
    hourlyLimitMxn: z.number().positive().max(20000).optional(),
    privacyAccepted: z.literal(true),
  });

  app.post('/api/sessions', async (request, reply) => {
    const parsed = createSessionSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Datos de sesión inválidos', details: parsed.error.flatten() });
    }

    const policy = getSectorPolicy(parsed.data.sectorId);
    const maxTxAmountMxn = parsed.data.maxTxAmountMxn ?? policy.maxTxAmountMxn;
    const hourlyLimitMxn = parsed.data.hourlyLimitMxn ?? policy.hourlyLimitMxn;

    const sessionId = ulid();
    const now = Math.floor(Date.now() / 1000);
    const userAliasHash = saltedIdentityHash(parsed.data.alias);
    const { saltHex, hashHex } = hashDuressPin(parsed.data.duressPin);

    db.prepare(
      `INSERT INTO device_sessions
       (session_id, user_alias_hash, alias_label, cold_pubkey_jwk, guardian_pubkey_jwk, sector_id, duress_pin_salt, duress_pin_hash, max_tx_amount_mxn, hourly_limit_mxn, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?)`
    ).run(
      sessionId,
      userAliasHash,
      parsed.data.aliasLabel,
      JSON.stringify(parsed.data.coldPubKeyJwk),
      parsed.data.guardianPubKeyJwk ? JSON.stringify(parsed.data.guardianPubKeyJwk) : null,
      policy.sectorId,
      saltHex,
      hashHex,
      maxTxAmountMxn,
      hourlyLimitMxn,
      now
    );

    return reply.code(201).send({
      sessionId,
      userAliasHash,
      aliasLabel: parsed.data.aliasLabel,
      sectorId: policy.sectorId,
      hasGuardian: Boolean(parsed.data.guardianPubKeyJwk),
      maxTxAmountMxn,
      hourlyLimitMxn,
      status: 'ACTIVE',
      createdAt: now,
    });
  });

  app.get('/api/sessions/:sessionId', async (request, reply) => {
    const { sessionId } = request.params as { sessionId: string };
    const session = db
      .prepare(
        `SELECT session_id, user_alias_hash, alias_label, sector_id,
                CASE WHEN guardian_pubkey_jwk IS NOT NULL THEN 1 ELSE 0 END AS has_guardian,
                max_tx_amount_mxn, hourly_limit_mxn, status, created_at, revoked_at
         FROM device_sessions WHERE session_id = ?`
      )
      .get(sessionId);
    if (!session) return reply.code(404).send({ error: 'Sesión no encontrada' });
    return session;
  });

  // Separación Oficina vs Calle: Emparejar Terminal Delegada (nunca entrega .sellokey)
  const pairTerminalSchema = z.object({
    terminalLabel: z.string().min(2).max(40),
    ttlSeconds: z.number().int().min(300).max(86400).default(28800),
    timestamp: z.number().int(),
    nonce: z.string().min(8),
    signatureBase64: z.string().min(20),
  });

  app.post('/api/sessions/:sessionId/pair-terminal', async (request, reply) => {
    if (rejectIfFieldTerminal(request, reply)) return;

    const { sessionId } = request.params as { sessionId: string };
    const parsed = pairTerminalSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Solicitud de emparejamiento inválida' });
    }

    const session = db
      .prepare('SELECT session_id, cold_pubkey_jwk, status, max_tx_amount_mxn, hourly_limit_mxn FROM device_sessions WHERE session_id = ?')
      .get(sessionId) as
      | {
          session_id: string;
          cold_pubkey_jwk: string;
          status: string;
          max_tx_amount_mxn: number;
          hourly_limit_mxn: number;
        }
      | undefined;

    if (!session) return reply.code(404).send({ error: 'Sesión no encontrada' });
    if (session.status !== 'ACTIVE') {
      return reply.code(403).send({ error: `Sesión bloqueada (${session.status}). No se puede emparejar terminal.` });
    }

    const now = Math.floor(Date.now() / 1000);
    if (Math.abs(now - parsed.data.timestamp) > 60) {
      return reply.code(400).send({ error: 'Timestamp fuera de ventana anti-replay (±60 s).' });
    }
    if (isNonceAlreadyUsed(parsed.data.nonce)) {
      return reply.code(409).send({ error: 'REPLAY_DETECTED', code: 'REPLAY_DETECTED' });
    }

    const message = `PAIR_TERMINAL|${sessionId}|${parsed.data.timestamp}|${parsed.data.nonce}`;
    const valid = verifyColdKeySignature({
      publicKeyJwk: JSON.parse(session.cold_pubkey_jwk) as JsonWebKey,
      message,
      signatureBase64: parsed.data.signatureBase64,
    });
    if (!valid) {
      return reply.code(401).send({ error: 'Firma de Llave Fría inválida para emparejar terminal.' });
    }

    const terminalId = ulid();
    const terminalSecret = `smx_term_${generateNonceHex(24)}`;
    const credentialHash = sha256Hex(terminalSecret);
    const expiresAt = now + parsed.data.ttlSeconds;

    const tx = db.transaction(() => {
      db.prepare('INSERT INTO signed_action_nonces (nonce, session_id, action_type, used_at) VALUES (?, ?, ?, ?)').run(
        parsed.data.nonce,
        sessionId,
        'PAIR_TERMINAL',
        now
      );
      db.prepare(
        `INSERT INTO paired_terminals (terminal_id, session_id, terminal_label, credential_hash, status, expires_at, created_at)
         VALUES (?, ?, ?, ?, 'ACTIVE', ?, ?)`
      ).run(terminalId, sessionId, parsed.data.terminalLabel, credentialHash, expiresAt, now);
    });
    tx.immediate();

    const pairingPayload = JSON.stringify({
      sessionId,
      terminalId,
      terminalLabel: parsed.data.terminalLabel,
      terminalSecret,
      maxTxAmountMxn: session.max_tx_amount_mxn,
      hourlyLimitMxn: session.hourly_limit_mxn,
      expiresAt,
    });

    return reply.header('Cache-Control', 'no-store').code(201).send({
      terminalId,
      sessionId,
      terminalLabel: parsed.data.terminalLabel,
      terminalSecret,
      expiresAt,
      pairingPayload,
    });
  });

  // CMP-04 Nivel 1: Registrar o rotar Llave Pública Guardián (2.ª llave co-firmante)
  const guardianSchema = z.object({
    guardianPubKeyJwk: z.record(z.unknown()),
    timestamp: z.number().int(),
    nonce: z.string().min(8),
    signatureBase64: z.string().min(20),
  });

  app.post('/api/sessions/:sessionId/guardian', async (request, reply) => {
    if (rejectIfFieldTerminal(request, reply)) return;

    const { sessionId } = request.params as { sessionId: string };
    const parsed = guardianSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Solicitud de registro de Guardián inválida' });
    }

    const session = db
      .prepare('SELECT session_id, cold_pubkey_jwk, status FROM device_sessions WHERE session_id = ?')
      .get(sessionId) as { session_id: string; cold_pubkey_jwk: string; status: string } | undefined;

    if (!session) return reply.code(404).send({ error: 'Sesión no encontrada' });

    const now = Math.floor(Date.now() / 1000);
    if (Math.abs(now - parsed.data.timestamp) > 60) {
      return reply.code(400).send({ error: 'Timestamp fuera de ventana anti-replay (±60 s).' });
    }
    if (isNonceAlreadyUsed(parsed.data.nonce)) {
      return reply.code(409).send({ error: 'REPLAY_DETECTED', code: 'REPLAY_DETECTED' });
    }

    const message = `REGISTER_GUARDIAN|${sessionId}|${parsed.data.timestamp}|${parsed.data.nonce}`;
    const valid = verifyColdKeySignature({
      publicKeyJwk: JSON.parse(session.cold_pubkey_jwk) as JsonWebKey,
      message,
      signatureBase64: parsed.data.signatureBase64,
    });
    if (!valid) {
      return reply.code(401).send({ error: 'Firma de Llave Fría inválida para registrar Guardián.' });
    }

    const tx = db.transaction(() => {
      db.prepare('INSERT INTO signed_action_nonces (nonce, session_id, action_type, used_at) VALUES (?, ?, ?, ?)').run(
        parsed.data.nonce,
        sessionId,
        'REGISTER_GUARDIAN',
        now
      );
      db.prepare('UPDATE device_sessions SET guardian_pubkey_jwk = ? WHERE session_id = ?').run(
        JSON.stringify(parsed.data.guardianPubKeyJwk),
        sessionId
      );
    });
    tx.immediate();

    return { ok: true, sessionId, hasGuardian: true };
  });

  // 4. Generar orden de cobro efímera CoDi (QR o Push) con derivación HKDF-SHA256 de un solo uso
  const createIntentSchema = z.object({
    sessionId: z.string().min(10),
    channel: z.enum(['QR', 'PUSH']),
    amountMxn: z.number().min(0.01).max(8000),
    concept: z.string().min(2).max(40),
    expirationSeconds: z.number().int().min(30).max(3600).default(360),
    phoneNumber: z.string().regex(/^\d{10}$/).optional(),
    duressCheckPin: z.string().optional(),
  });

  app.post('/api/intents', async (request, reply) => {
    const parsed = createIntentSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Parámetros de cobro inválidos', details: parsed.error.flatten() });
    }

    const now = Math.floor(Date.now() / 1000);
    const bearerCred = extractBearerCredential(request);
    if (bearerCred) {
      const terminal = getTerminalByCredential(bearerCred);
      if (
        !terminal ||
        terminal.status !== 'ACTIVE' ||
        terminal.expires_at < now ||
        terminal.session_id !== parsed.data.sessionId
      ) {
        return reply.code(403).send({
          error: 'Credencial de terminal inválida, expirada o revocada.',
        });
      }
    }

    const session = db
      .prepare('SELECT * FROM device_sessions WHERE session_id = ?')
      .get(parsed.data.sessionId) as
      | {
          session_id: string;
          duress_pin_salt: string | null;
          duress_pin_hash: string;
          max_tx_amount_mxn: number;
          hourly_limit_mxn: number;
          status: string;
        }
      | undefined;

    if (!session) return reply.code(404).send({ error: 'Sesión no encontrada' });

    if (session.status !== 'ACTIVE') {
      return reply.code(403).send({
        error: `Sesión bloqueada (${session.status}). No se permiten nuevos cobros ni entregas.`,
        status: session.status,
      });
    }

    // Detección silenciosa de Modo Coacción (Duress PIN con scrypt + timingSafeEqual)
    if (parsed.data.duressCheckPin) {
      const isDuressMatch = session.duress_pin_salt
        ? verifyDuressPin(parsed.data.duressCheckPin, session.duress_pin_salt, session.duress_pin_hash)
        : sha256Hex(`${config.hashSalt}:duress:${session.session_id}:${parsed.data.duressCheckPin}`) ===
          session.duress_pin_hash;

      if (isDuressMatch) {
        const revokeTx = db.transaction(() => {
          db.prepare(`UPDATE device_sessions SET status = 'DURESS_LOCKED', revoked_at = ? WHERE session_id = ?`).run(
            now,
            session.session_id
          );
          db.prepare(`UPDATE paired_terminals SET status = 'REVOKED' WHERE session_id = ? AND status = 'ACTIVE'`).run(
            session.session_id
          );
          db.prepare(`UPDATE payment_intents SET status = 'BLOCKED_REVOKED' WHERE session_id = ? AND status = 'PENDING'`).run(
            session.session_id
          );
        });
        revokeTx.immediate();

        broadcastSse('session_revoked', {
          sessionId: session.session_id,
          status: 'DURESS_LOCKED',
          reason: 'Alerta silenciosa de coacción activada',
          timestamp: now,
        });
        return reply.code(403).send({
          error: 'Operación retenida por protocolo de seguridad.',
          status: 'DURESS_LOCKED',
        });
      }
    }

    if (parsed.data.amountMxn > session.max_tx_amount_mxn) {
      return reply.code(403).send({
        error: `El monto ($${parsed.data.amountMxn} MXN) excede el tope efímero por transacción ($${session.max_tx_amount_mxn} MXN).`,
      });
    }

    const oneHourAgo = now - 3600;
    const hourlyRow = db
      .prepare(
        `SELECT COALESCE(SUM(amount_mxn), 0) AS total
         FROM payment_intents
         WHERE session_id = ? AND created_at >= ? AND status IN ('PENDING', 'SETTLED')`
      )
      .get(session.session_id, oneHourAgo) as { total: number };

    if (hourlyRow.total + parsed.data.amountMxn > session.hourly_limit_mxn) {
      return reply.code(403).send({
        error: `Límite horario efímero superado ($${session.hourly_limit_mxn} MXN/h).`,
      });
    }

    if (parsed.data.channel === 'PUSH' && !parsed.data.phoneNumber) {
      return reply.code(400).send({ error: 'phoneNumber (10 dígitos) es obligatorio para canal PUSH.' });
    }

    const intentId = ulid();
    const effectiveExpiration = config.allowLocalSimulation
      ? parsed.data.expirationSeconds
      : Math.max(360, parsed.data.expirationSeconds);
    const expiresAt = now + effectiveExpiration;
    const numRef = String(Math.floor(100000 + Math.random() * 899999));
    const nonceHex = generateNonceHex(32);

    const { keyFingerprint, commitmentMac, serverSignature } = deriveEphemeralCommitment({
      sessionId: session.session_id,
      intentId,
      amountMxn: parsed.data.amountMxn,
      expiresAt,
      nonceHex,
    });

    let codiQrId = '';
    let qrPayload = '';
    let simulated = false;

    if (parsed.data.channel === 'QR') {
      const qrRes = await createPeyQr({
        amount: parsed.data.amountMxn,
        concept: parsed.data.concept,
        expiration: effectiveExpiration,
        numRef,
        metadata: {
          ephemeralIntentId: intentId,
          hkdfFingerprint: keyFingerprint,
        },
      });
      codiQrId = qrRes.codiQrId;
      qrPayload = qrRes.qrPayload;
      simulated = qrRes.simulated;
    } else {
      const pushRes = await createPeyPush({
        phoneNumber: parsed.data.phoneNumber!,
        amount: parsed.data.amountMxn,
        concept: parsed.data.concept,
        expiration: effectiveExpiration,
        numRef,
        metadata: {
          ephemeralIntentId: intentId,
          hkdfFingerprint: keyFingerprint,
        },
      });
      codiQrId = pushRes.codiPushId;
      qrPayload = `PUSH:${parsed.data.phoneNumber!.slice(-4)}`;
      simulated = pushRes.simulated;
    }

    db.prepare(
      `INSERT INTO payment_intents
       (intent_id, session_id, channel, codi_qr_id, qr_payload, num_ref, amount_mxn, concept, ephemeral_nonce, hkdf_key_fingerprint, commitment_mac, server_signature, expires_at, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?)`
    ).run(
      intentId,
      session.session_id,
      parsed.data.channel,
      codiQrId,
      qrPayload,
      numRef,
      parsed.data.amountMxn,
      parsed.data.concept,
      nonceHex,
      keyFingerprint,
      commitmentMac,
      serverSignature,
      expiresAt,
      now
    );

    const responseObj = {
      intentId,
      sessionId: session.session_id,
      channel: parsed.data.channel,
      codiQrId,
      qrPayload,
      numRef,
      amountMxn: parsed.data.amountMxn,
      concept: parsed.data.concept,
      hkdfKeyFingerprint: keyFingerprint,
      commitmentMac,
      expiresAt,
      status: 'PENDING',
      simulated,
    };

    broadcastSse('intent_created', responseObj);
    return reply.code(201).send(responseObj);
  });

  app.get('/api/intents', async () => {
    const now = Math.floor(Date.now() / 1000);
    db.prepare(`UPDATE payment_intents SET status = 'EXPIRED' WHERE status = 'PENDING' AND expires_at < ?`).run(now);
    return db
      .prepare(
        `SELECT intent_id, session_id, channel, codi_qr_id, qr_payload, num_ref, amount_mxn, concept,
                hkdf_key_fingerprint, expires_at, status, settled_tx_id, duplicate_attempts, created_at
         FROM payment_intents ORDER BY created_at DESC LIMIT 30`
      )
      .all();
  });

  // 5. Kill-Switch Transaccional Instantáneo (Llave Fría o Guardián, ventana ±60s, anti-replay)
  const killSwitchSchema = z.object({
    sessionId: z.string().min(10),
    timestamp: z.number().int(),
    nonce: z.string().min(8),
    signatureBase64: z.string().min(20),
  });

  app.post(
    '/api/sessions/kill-switch',
    { config: { rateLimit: { max: config.rateLimitSensitiveMax, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const parsed = killSwitchSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: 'Solicitud de Kill-Switch inválida' });
      }

      const session = db
        .prepare('SELECT session_id, cold_pubkey_jwk, guardian_pubkey_jwk, status FROM device_sessions WHERE session_id = ?')
        .get(parsed.data.sessionId) as
        | { session_id: string; cold_pubkey_jwk: string; guardian_pubkey_jwk: string | null; status: string }
        | undefined;

      if (!session) return reply.code(404).send({ error: 'Sesión no encontrada' });

      const now = Math.floor(Date.now() / 1000);
      if (Math.abs(now - parsed.data.timestamp) > 60) {
        return reply.code(400).send({ error: 'Timestamp fuera de ventana anti-replay (±60 s).' });
      }

      if (isNonceAlreadyUsed(parsed.data.nonce)) {
        return reply.code(409).send({ error: 'REPLAY_DETECTED', code: 'REPLAY_DETECTED' });
      }

      const message = `REVOKE_SESSION|${parsed.data.sessionId}|${parsed.data.timestamp}|${parsed.data.nonce}`;
      let actor: 'OWNER_COLD_KEY' | 'GUARDIAN_KEY' | null = null;

      if (
        verifyColdKeySignature({
          publicKeyJwk: JSON.parse(session.cold_pubkey_jwk) as JsonWebKey,
          message,
          signatureBase64: parsed.data.signatureBase64,
        })
      ) {
        actor = 'OWNER_COLD_KEY';
      } else if (
        session.guardian_pubkey_jwk &&
        verifyColdKeySignature({
          publicKeyJwk: JSON.parse(session.guardian_pubkey_jwk) as JsonWebKey,
          message,
          signatureBase64: parsed.data.signatureBase64,
        })
      ) {
        actor = 'GUARDIAN_KEY';
      }

      if (!actor) {
        return reply.code(401).send({ error: 'Firma de Llave Fría o Guardián inválida. Revocación rechazada.' });
      }

      try {
        const revokeTx = db.transaction(() => {
          db.prepare('INSERT INTO signed_action_nonces (nonce, session_id, action_type, used_at) VALUES (?, ?, ?, ?)').run(
            parsed.data.nonce,
            session.session_id,
            'KILL_SWITCH',
            now
          );
          db.prepare(`UPDATE device_sessions SET status = 'REVOKED_KILLSWITCH', revoked_at = ? WHERE session_id = ?`).run(
            now,
            session.session_id
          );
          db.prepare(`UPDATE paired_terminals SET status = 'REVOKED' WHERE session_id = ? AND status = 'ACTIVE'`).run(
            session.session_id
          );
          const cancelled = db
            .prepare(`UPDATE payment_intents SET status = 'BLOCKED_REVOKED' WHERE session_id = ? AND status = 'PENDING'`)
            .run(session.session_id);
          return cancelled.changes;
        });

        const blockedIntents = revokeTx.immediate();
        const result = {
          sessionId: session.session_id,
          status: 'REVOKED_KILLSWITCH',
          actor,
          blockedPendingIntents: blockedIntents,
          revokedAt: now,
        };

        broadcastSse('session_revoked', result);
        return result;
      } catch (err) {
        const msg = (err as Error).message || '';
        if (msg.includes('UNIQUE constraint failed')) {
          return reply.code(409).send({ error: 'REPLAY_DETECTED', code: 'REPLAY_DETECTED' });
        }
        throw err;
      }
    }
  );

  // CMP-04 Nivel 2: Recuperación de Llave Perdida vía Prueba Bancaria Real ($0.01 MXN + Time-Lock)
  const clabeChallengeSchema = z.object({
    sessionId: z.string().min(10),
    ownerAlias: z.string().min(4).max(32),
  });

  app.post(
    '/api/recovery/clabe-challenge',
    { config: { rateLimit: { max: config.rateLimitSensitiveMax, timeWindow: '1 minute' } } },
    async (request, reply) => {
      if (rejectIfFieldTerminal(request, reply)) return;

      const parsed = clabeChallengeSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: 'Datos inválidos para reto de recuperación.' });
      }

      const session = db
        .prepare('SELECT session_id, user_alias_hash, status FROM device_sessions WHERE session_id = ?')
        .get(parsed.data.sessionId) as { session_id: string; user_alias_hash: string; status: string } | undefined;

      if (!session) return reply.code(404).send({ error: 'Sesión no encontrada' });

      const candidateHash = saltedIdentityHash(parsed.data.ownerAlias);
      const a = Buffer.from(candidateHash, 'hex');
      const b = Buffer.from(session.user_alias_hash, 'hex');
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        return reply.code(403).send({ error: 'El alias ingresado no coincide con el titular de la sesión.' });
      }

      const challengeId = ulid();
      const now = Math.floor(Date.now() / 1000);
      const nonceConcept = `REC-SELLOMX-${generateNonceHex(3).toUpperCase()}`;
      const unlockAfterUnix = now + config.recoveryTimelockSeconds;
      const numRef = String(Math.floor(100000 + Math.random() * 899999));

      const qrRes = await createPeyQr({
        amount: 0.01,
        concept: nonceConcept,
        expiration: 360,
        numRef,
        metadata: {
          recoveryChallengeId: challengeId,
          sessionId: session.session_id,
          nonceConcept,
        },
      });

      db.prepare(
        `INSERT INTO recovery_challenges
         (challenge_id, session_id, nonce_concept, expected_amount_mxn, unlock_after_unix, status, codi_qr_id, created_at)
         VALUES (?, ?, ?, 0.01, ?, 'PENDING_MICRO_TX', ?, ?)`
      ).run(challengeId, session.session_id, nonceConcept, unlockAfterUnix, qrRes.codiQrId, now);

      return reply.header('Cache-Control', 'no-store').code(201).send({
        challengeId,
        sessionId: session.session_id,
        nonceConcept,
        expectedAmountMxn: 0.01,
        unlockAfterUnix,
        codiQrId: qrRes.codiQrId,
        qrPayload: qrRes.qrPayload,
        numRef,
        simulated: qrRes.simulated,
      });
    }
  );

  app.get('/api/recovery/challenges/:sessionId', async (request, reply) => {
    if (rejectIfFieldTerminal(request, reply)) return;
    const { sessionId } = request.params as { sessionId: string };
    const rows = db
      .prepare('SELECT * FROM recovery_challenges WHERE session_id = ? ORDER BY created_at DESC LIMIT 10')
      .all(sessionId);
    return reply.header('Cache-Control', 'no-store').send(rows);
  });

  // 6. Receptor oficial de Standard Webhooks de Pey (transacción atómica BEGIN IMMEDIATE)
  app.post('/api/webhooks/pey', async (request, reply) => {
    const rawBody = (request as unknown as { rawBody?: string }).rawBody || JSON.stringify(request.body || {});
    let verified: { event: Record<string, unknown>; webhookId: string | null };
    try {
      verified = verifyPeyWebhook(rawBody, request.headers);
    } catch (err) {
      request.log.warn({ err }, 'Firma Standard Webhooks inválida');
      return reply.code(401).send({ error: 'Firma de webhook inválida' });
    }

    const { event, webhookId } = verified;
    const eventType = String(event.type || '');
    if (eventType !== 'codi.qr.payment_received' && eventType !== 'codi.pn.payment_received') {
      return { received: true, ignoredEvent: eventType };
    }

    const txIdPey = String(event.transactionId || ulid());
    const codiQrId = String(event.codiQrId || event.numRef || 'N/A');
    const numRef = String(event.numRef || '');
    const amount = Number(event.amount || 0);
    const datePaid = Number(event.datePaid || Math.floor(Date.now() / 1000));
    const metadata = (event.metadata || {}) as Record<string, unknown>;
    const trackingKey = String(metadata.trackingKey || 'SIN_CLAVE_RASTREO');
    const extMeta = (metadata.externalMetadata || {}) as Record<string, unknown>;
    const now = Math.floor(Date.now() / 1000);

    type WebhookTxResult =
      | { idempotentReplay: true; webhookId: string }
      | {
          idempotentReplay: false;
          kind: 'RECOVERY';
          sessionId: string;
          challengeId: string;
          notification: Record<string, unknown>;
        }
      | {
          idempotentReplay: false;
          kind: 'PAYMENT';
          notification: Record<string, unknown>;
        };

    const runAtomic = db.transaction((): WebhookTxResult => {
      if (webhookId) {
        const seen = db.prepare('SELECT webhook_id FROM processed_webhooks WHERE webhook_id = ?').get(webhookId);
        if (seen) {
          return { idempotentReplay: true, webhookId };
        }
        db.prepare('INSERT INTO processed_webhooks (webhook_id, received_at) VALUES (?, ?)').run(webhookId, now);
      }

      // Revisar si corresponde a un reto de recuperación CMP-04 ($0.01 MXN)
      const challenge = db
        .prepare(
          `SELECT * FROM recovery_challenges
           WHERE (challenge_id = ? OR codi_qr_id = ? OR nonce_concept = ?)
             AND status = 'PENDING_MICRO_TX'
           ORDER BY created_at DESC LIMIT 1`
        )
        .get(
          String(extMeta.recoveryChallengeId || ''),
          codiQrId,
          String(extMeta.nonceConcept || event.concept || '')
        ) as
        | {
            challenge_id: string;
            session_id: string;
            expected_amount_mxn: number;
          }
        | undefined;

      if (challenge && amount >= challenge.expected_amount_mxn) {
        db.prepare(
          `UPDATE recovery_challenges
           SET status = 'VERIFIED_REVOKED', verified_tracking_key = ?
           WHERE challenge_id = ?`
        ).run(trackingKey, challenge.challenge_id);

        db.prepare(
          `UPDATE device_sessions SET status = 'REVOKED_CLABE_RECOVERY', revoked_at = ? WHERE session_id = ?`
        ).run(now, challenge.session_id);

        db.prepare(`UPDATE paired_terminals SET status = 'REVOKED' WHERE session_id = ? AND status = 'ACTIVE'`).run(
          challenge.session_id
        );

        db.prepare(`UPDATE payment_intents SET status = 'BLOCKED_REVOKED' WHERE session_id = ? AND status = 'PENDING'`).run(
          challenge.session_id
        );

        const block = appendLedgerBlockInTx({
          txIdPey,
          intentId: null,
          trackingKeySpei: trackingKey,
          codiQrId,
          amountMxn: amount,
          datePaidUnix: datePaid,
          eventStatus: 'CLABE_RECOVERY_VERIFIED',
        });

        return {
          idempotentReplay: false,
          kind: 'RECOVERY',
          sessionId: challenge.session_id,
          challengeId: challenge.challenge_id,
          notification: {
            eventType,
            txIdPey,
            intentId: null,
            trackingKeySpei: trackingKey,
            codiQrId,
            amountMxn: amount,
            ledgerStatus: 'CLABE_RECOVERY_VERIFIED',
            deliveryAuthorized: false,
            recoveryChallengeId: challenge.challenge_id,
            block,
          },
        };
      }

      // Flujo normal de pago de intención efímera
      const intent = db
        .prepare(
          `SELECT * FROM payment_intents
           WHERE intent_id = ? OR codi_qr_id = ? OR num_ref = ?
           ORDER BY created_at DESC LIMIT 1`
        )
        .get(String(extMeta.ephemeralIntentId || ''), codiQrId, numRef) as
        | {
            intent_id: string;
            session_id: string;
            status: string;
            settled_tx_id: string | null;
          }
        | undefined;

      let ledgerStatus: 'SETTLED' | 'DUPLICATE_FLAGGED' | 'BLOCKED_REVOKED' = 'SETTLED';
      let deliveryAuthorized = true;

      if (intent) {
        const session = db
          .prepare('SELECT status FROM device_sessions WHERE session_id = ?')
          .get(intent.session_id) as { status: string } | undefined;

        if (session && session.status !== 'ACTIVE') {
          ledgerStatus = 'BLOCKED_REVOKED';
          deliveryAuthorized = false;
          db.prepare(`UPDATE payment_intents SET status = 'BLOCKED_REVOKED' WHERE intent_id = ?`).run(intent.intent_id);
        } else if (intent.status === 'SETTLED' && intent.settled_tx_id !== txIdPey) {
          ledgerStatus = 'DUPLICATE_FLAGGED';
          deliveryAuthorized = false;
          db.prepare(`UPDATE payment_intents SET duplicate_attempts = duplicate_attempts + 1 WHERE intent_id = ?`).run(
            intent.intent_id
          );
          db.prepare(
            `INSERT OR IGNORE INTO duplicate_incidents
             (incident_id, intent_id, original_tx_id, duplicate_tx_id, tracking_key_spei, amount_mxn, status, created_at)
             VALUES (?, ?, ?, ?, ?, ?, 'OPEN', ?)`
          ).run(ulid(), intent.intent_id, intent.settled_tx_id || 'UNKNOWN', txIdPey, trackingKey, amount, now);
        } else {
          ledgerStatus = 'SETTLED';
          deliveryAuthorized = true;
          db.prepare(`UPDATE payment_intents SET status = 'SETTLED', settled_tx_id = ? WHERE intent_id = ?`).run(
            txIdPey,
            intent.intent_id
          );
        }
      }

      const block = appendLedgerBlockInTx({
        txIdPey,
        intentId: intent ? intent.intent_id : null,
        trackingKeySpei: trackingKey,
        codiQrId,
        amountMxn: amount,
        datePaidUnix: datePaid,
        eventStatus: ledgerStatus,
      });

      return {
        idempotentReplay: false,
        kind: 'PAYMENT',
        notification: {
          eventType,
          txIdPey,
          intentId: intent ? intent.intent_id : null,
          trackingKeySpei: trackingKey,
          codiQrId,
          amountMxn: amount,
          ledgerStatus,
          deliveryAuthorized,
          block,
        },
      };
    });

    const txResult = runAtomic.immediate();

    if (txResult.idempotentReplay) {
      return { ok: true, idempotentReplay: true, webhookId: txResult.webhookId };
    }

    if (txResult.kind === 'RECOVERY') {
      broadcastSse('session_revoked', {
        sessionId: txResult.sessionId,
        status: 'REVOKED_CLABE_RECOVERY',
        reason: 'Recuperación verificada por micro-transacción bancaria',
        timestamp: now,
      });
    }

    broadcastSse('payment_update', txResult.notification);
    return { ok: true, ...txResult.notification };
  });

  // CMP-03: Expedientes de incidentes por doble pago (conciliación CEP sin custodia)
  app.get('/api/incidents/duplicates', async (request, reply) => {
    if (rejectIfFieldTerminal(request, reply)) return;
    const incidents = db.prepare('SELECT * FROM duplicate_incidents ORDER BY created_at DESC LIMIT 50').all();
    return reply.header('Cache-Control', 'no-store').send({ incidents });
  });

  const resolveIncidentSchema = z.object({
    merchantNote: z.string().max(200).optional(),
  });

  app.post('/api/incidents/duplicates/:incidentId/resolve', async (request, reply) => {
    if (rejectIfFieldTerminal(request, reply)) return;
    const { incidentId } = request.params as { incidentId: string };
    const parsed = resolveIncidentSchema.safeParse(request.body || {});
    const note = parsed.success ? parsed.data.merchantNote || 'Devolución confirmada por titular' : 'Devolución confirmada';
    const now = Math.floor(Date.now() / 1000);

    const res = db
      .prepare(
        `UPDATE duplicate_incidents
         SET status = 'REFUND_CONFIRMED_BY_MERCHANT', merchant_note = ?, resolved_at = ?
         WHERE incident_id = ?`
      )
      .run(note, now, incidentId);

    if (res.changes === 0) return reply.code(404).send({ error: 'Incidente no encontrado' });
    return db.prepare('SELECT * FROM duplicate_incidents WHERE incident_id = ?').get(incidentId);
  });

  // 7. Consulta y verificación en vivo de la Bitácora Inmutable de Auditoría
  app.get('/api/ledger', async () => {
    const blocks = db.prepare('SELECT * FROM audit_ledger_blocks ORDER BY block_index DESC LIMIT 50').all();
    const integrity = verifyLedgerIntegrity();
    return { integrity, blocks };
  });

  // 8. Corte de turno CEP para conciliación y CFDI 4.0 (solo lectura, forma de pago 03)
  app.get('/api/reports/shift-cut', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const query = (request.query || {}) as { format?: string };
    const format = query.format === 'csv' ? 'csv' : 'json';

    const rawRows = db
      .prepare(
        `SELECT b.block_index, b.tx_id_pey, b.intent_id, b.tracking_key_spei, b.codi_qr_id,
                b.amount_mxn, b.date_paid_unix, b.event_status, b.block_hash, b.created_at,
                p.channel, p.concept
         FROM audit_ledger_blocks b
         LEFT JOIN payment_intents p ON b.intent_id = p.intent_id
         ORDER BY b.block_index ASC`
      )
      .all() as Array<{
      block_index: number;
      tx_id_pey: string;
      intent_id: string | null;
      tracking_key_spei: string;
      codi_qr_id: string;
      amount_mxn: number;
      date_paid_unix: number;
      event_status: string;
      block_hash: string;
      created_at: number;
      channel: string | null;
      concept: string | null;
    }>;

    const ledgerIntegrity = verifyLedgerIntegrity();
    const generatedAtIso = new Date().toISOString();
    let totalSettledCount = 0;
    let settledSum = 0;
    let totalDuplicateFlaggedCount = 0;

    const rows = rawRows.map((r) => {
      if (r.event_status === 'SETTLED') {
        totalSettledCount += 1;
        settledSum += Number(r.amount_mxn || 0);
      } else if (r.event_status === 'DUPLICATE_FLAGGED') {
        totalDuplicateFlaggedCount += 1;
      }
      const ts = r.date_paid_unix || r.created_at;
      return {
        blockIndex: r.block_index,
        dateUtcIso: new Date(ts * 1000).toISOString(),
        dateCdmx: formatCdmxTimestamp(ts),
        eventStatus: r.event_status,
        amountMxn: Number(Number(r.amount_mxn || 0).toFixed(2)),
        trackingKeySpei: r.tracking_key_spei,
        cfdiPaymentFormCode: '03',
        channel: r.channel || 'QR',
        concept: r.concept || 'Cobro CoDi verificado',
        txIdPey: r.tx_id_pey,
        codiQrId: r.codi_qr_id,
        blockHash: r.block_hash,
      };
    });

    const totalSettledMxn = Number(settledSum.toFixed(2));
    const cfdiPaymentFormCode = '03';

    if (format === 'csv') {
      const headers = [
        'registro_num',
        'fecha_utc',
        'fecha_cdmx',
        'estado',
        'monto_mxn',
        'clave_cep_banxico',
        'forma_pago_cfdi',
        'canal',
        'concepto',
        'folio_pey',
        'hash_bloque_sha256',
        'cadena_integra',
      ];
      const integrityFlag = ledgerIntegrity.valid ? 'SI' : 'NO';
      const lines = [
        headers.join(','),
        ...rows.map((r) =>
          [
            r.blockIndex,
            r.dateUtcIso,
            r.dateCdmx,
            r.eventStatus,
            r.amountMxn.toFixed(2),
            r.trackingKeySpei,
            r.cfdiPaymentFormCode,
            r.channel,
            r.concept,
            r.txIdPey || r.codiQrId,
            r.blockHash,
            integrityFlag,
          ]
            .map(sanitizeCsvCell)
            .join(',')
        ),
      ];
      const csvDate = formatCdmxTimestamp(Math.floor(Date.now() / 1000)).slice(0, 10);
      const csvBody = `\uFEFF${lines.join('\r\n')}\r\n`;
      return reply
        .header('Content-Type', 'text/csv; charset=utf-8')
        .header('Content-Disposition', `attachment; filename="sellomx_corte_cep_${csvDate}.csv"`)
        .header('Cache-Control', 'no-store')
        .send(csvBody);
    }

    const summaryPayload = {
      generatedAtIso,
      totalSettledCount,
      totalSettledMxn,
      totalDuplicateFlaggedCount,
      cfdiPaymentFormCode,
      ledgerIntegrity,
      rows,
    };
    const cutSignatureEd25519 = signLedgerBlock(JSON.stringify(summaryPayload));
    return {
      ...summaryPayload,
      cutSignatureEd25519,
    };
  });

  await app.listen({ port: config.port, host: config.host });
}

setup().catch((err) => {
  app.log.error(err);
  process.exit(1);
});
