import crypto from 'node:crypto';
import { config } from './config';

// Par de llaves Ed25519 del servidor para firmar compromisos de intención y bloques de auditoría.
// En producción debe proveerse LEDGER_PRIVATE_KEY_PEM para persistencia entre reinicios.
const serverKeyPair = config.ledgerPrivateKeyPem
  ? {
      privateKey: crypto.createPrivateKey(config.ledgerPrivateKeyPem),
      publicKey: crypto.createPublicKey(config.ledgerPrivateKeyPem),
    }
  : crypto.generateKeyPairSync('ed25519');

export const SERVER_PUBLIC_KEY_PEM = serverKeyPair.publicKey
  .export({ type: 'spki', format: 'pem' })
  .toString();

export function sha256Hex(input: string): string {
  return crypto.createHash('sha256').update(input, 'utf8').digest('hex');
}

/**
 * Hash irreversible LFPDPPP con pimienta del servidor (SERVER_PEPPER) y sal.
 * Nunca se almacenan teléfonos, alias ni CURP en texto plano en SQLite ni logs.
 */
export function saltedIdentityHash(rawIdentifier: string): string {
  const normalized = rawIdentifier.trim().toUpperCase();
  return sha256Hex(`${config.serverPepper}::${config.hashSalt}::${normalized}`);
}

export function generateNonceHex(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('hex');
}

export function timingSafeEqualBase64(aBase64: string, bBase64: string): boolean {
  const aBuf = Buffer.from(aBase64, 'base64');
  const bBuf = Buffer.from(bBase64, 'base64');
  if (aBuf.length === 0 || aBuf.length !== bBuf.length) return false;
  return crypto.timingSafeEqual(aBuf, bBuf);
}

/**
 * Deriva un resumen resistente a fuerza bruta para el PIN de coacción (Duress PIN) usando scrypt.
 */
export function hashDuressPin(pin: string): { saltHex: string; hashHex: string } {
  const saltHex = crypto.randomBytes(16).toString('hex');
  const hashHex = crypto.scryptSync(`${config.serverPepper}:${pin}`, saltHex, 32).toString('hex');
  return { saltHex, hashHex };
}

export function verifyDuressPin(pin: string, saltHex: string | null, expectedHashHex: string): boolean {
  if (!saltHex || !expectedHashHex) return false;
  try {
    const derived = crypto.scryptSync(`${config.serverPepper}:${pin}`, saltHex, 32);
    const expected = Buffer.from(expectedHashHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

/**
 * Derivación de llave efímera de un solo uso por transacción usando HKDF-SHA256.
 * Nunca se reutiliza entre órdenes; se descarta de memoria inmediatamente tras generar el compromiso.
 */
export function deriveEphemeralCommitment(params: {
  sessionId: string;
  intentId: string;
  amountMxn: number;
  expiresAt: number;
  nonceHex: string;
}): { keyFingerprint: string; commitmentMac: string; serverSignature: string } {
  const ikm = crypto.createHash('sha256').update(`${config.serverPepper}:${config.hashSalt}:${params.sessionId}`).digest();
  const salt = Buffer.from(params.nonceHex, 'hex');
  const info = Buffer.from(
    `SelloMX-v2|${params.intentId}|${params.amountMxn.toFixed(2)}|${params.expiresAt}`,
    'utf8'
  );

  const ephemeralKey = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, info, 32));
  try {
    const keyFingerprint = crypto.createHash('sha256').update(ephemeralKey).digest('hex').slice(0, 32);
    const payload = `${params.intentId}|${params.sessionId}|${params.amountMxn.toFixed(2)}|${params.expiresAt}|${params.nonceHex}`;
    const commitmentMac = crypto.createHmac('sha256', ephemeralKey).update(payload).digest('hex');
    const serverSignature = crypto
      .sign(null, Buffer.from(payload, 'utf8'), serverKeyPair.privateKey)
      .toString('base64');

    return { keyFingerprint, commitmentMac, serverSignature };
  } finally {
    ephemeralKey.fill(0);
  }
}

export function signLedgerBlock(canonicalPayload: string): string {
  return crypto
    .sign(null, Buffer.from(canonicalPayload, 'utf8'), serverKeyPair.privateKey)
    .toString('base64');
}

export function verifyServerSignature(canonicalPayload: string, signatureBase64: string): boolean {
  try {
    return crypto.verify(
      null,
      Buffer.from(canonicalPayload, 'utf8'),
      serverKeyPair.publicKey,
      Buffer.from(signatureBase64, 'base64')
    );
  } catch {
    return false;
  }
}

/**
 * Verifica la firma ECDSA P-256 (Web Crypto API) generada localmente por la Llave Fría o Guardián
 * sin que ninguna clave privada salga jamás del dispositivo del usuario.
 */
export function verifyColdKeySignature(params: {
  publicKeyJwk: JsonWebKey;
  message: string;
  signatureBase64: string;
}): boolean {
  try {
    const pubKey = crypto.createPublicKey({ key: params.publicKeyJwk as crypto.JsonWebKey, format: 'jwk' });
    const sigBuf = Buffer.from(params.signatureBase64, 'base64');
    return crypto.verify(
      'sha256',
      Buffer.from(params.message, 'utf8'),
      { key: pubKey, dsaEncoding: 'ieee-p1363' },
      sigBuf
    );
  } catch {
    return false;
  }
}
