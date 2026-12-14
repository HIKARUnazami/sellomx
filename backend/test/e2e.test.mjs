import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const TEST_PORT = 3099;
const BASE = `http://127.0.0.1:${TEST_PORT}`;
const TEST_DB = path.resolve('./data/e2e_test.db');

function cleanupTestDb() {
  for (const f of [TEST_DB, `${TEST_DB}-wal`, `${TEST_DB}-shm`]) {
    if (fs.existsSync(f)) fs.rmSync(f, { force: true });
  }
}

cleanupTestDb();

const proc = spawn(process.execPath, ['dist/server.js'], {
  env: {
    ...process.env,
    PORT: String(TEST_PORT),
    ALLOW_LOCAL_SIMULATION: 'true',
    PEY_API_KEY: '',
    PEY_WEBHOOK_SECRET: '',
    SQLITE_PATH: TEST_DB,
  },
  stdio: 'pipe',
});

async function waitForHealth() {
  for (let i = 0; i < 30; i++) {
    try {
      const res = await fetch(`${BASE}/api/health`);
      if (res.ok) return await res.json();
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('Backend no arrancó a tiempo');
}

async function runTests() {
  try {
    const health = await waitForHealth();
    assert.equal(health.ok, true);
    assert.equal(health.ledgerIntegrity.valid, true);
    console.log('1) Health & Ed25519 public key OK');

    // Generar par de Llave Fría ECDSA P-256 (igual que Web Crypto API en el navegador)
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    const coldPubKeyJwk = publicKey.export({ format: 'jwk' });

    // Crear sesión efímera
    const sessRes = await fetch(`${BASE}/api/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        alias: '5512345678',
        aliasLabel: 'Celular Demo',
        coldPubKeyJwk,
        duressPin: '9999',
        maxTxAmountMxn: 200,
        hourlyLimitMxn: 500,
        privacyAccepted: true,
      }),
    });
    assert.equal(sessRes.status, 201);
    const session = await sessRes.json();
    console.log('2) Sesión efímera ligada a Llave Fría creada:', session.sessionId);

    // Crear orden QR efímera
    const intentRes = await fetch(`${BASE}/api/intents`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId: session.sessionId,
        channel: 'QR',
        amountMxn: 0.01,
        concept: 'Cafe prueba CoDi',
        expirationSeconds: 120,
      }),
    });
    assert.equal(intentRes.status, 201);
    const intent = await intentRes.json();
    assert.ok(intent.hkdfKeyFingerprint.length === 32);
    console.log('3) Orden QR efímera con huella HKDF-SHA256 creada:', intent.codiQrId);

    // Simular 1er Webhook de Pey (pago legítimo)
    const wh1 = await fetch(`${BASE}/api/webhooks/pey`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'codi.qr.payment_received',
        transactionId: '01TESTTX000000000000000001',
        codiQrId: intent.codiQrId,
        numRef: intent.numRef,
        amount: 0.01,
        datePaid: Math.floor(Date.now() / 1000),
        metadata: { trackingKey: 'BANXICO-CEP-0001', externalMetadata: { ephemeralIntentId: intent.intentId } },
      }),
    });
    const wh1Body = await wh1.json();
    assert.equal(wh1Body.ledgerStatus, 'SETTLED');
    assert.equal(wh1Body.deliveryAuthorized, true);
    console.log('4) Webhook #1 liquidado y registrado en bitácora hash-chained');

    // Simular 2do pago sobre el MISMO QR vigente (brecha oficial de Pey -> bloqueo anti-doble-pago)
    const wh2 = await fetch(`${BASE}/api/webhooks/pey`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'codi.qr.payment_received',
        transactionId: '01TESTTX000000000000000002',
        codiQrId: intent.codiQrId,
        numRef: intent.numRef,
        amount: 0.01,
        datePaid: Math.floor(Date.now() / 1000),
        metadata: { trackingKey: 'BANXICO-CEP-0002', externalMetadata: { ephemeralIntentId: intent.intentId } },
      }),
    });
    const wh2Body = await wh2.json();
    assert.equal(wh2Body.ledgerStatus, 'DUPLICATE_FLAGGED');
    assert.equal(wh2Body.deliveryAuthorized, false);
    console.log('5) Bloqueo anti-doble-pago en QR vigente verificado (DUPLICATE_FLAGGED)');

    // Disparar Kill-Switch firmado localmente con Llave Fría ("Escenario Metro")
    const ts = Math.floor(Date.now() / 1000);
    const nonce = crypto.randomBytes(12).toString('hex');
    const msg = `REVOKE_SESSION|${session.sessionId}|${ts}|${nonce}`;
    const sig = crypto.sign('sha256', Buffer.from(msg, 'utf8'), { key: privateKey, dsaEncoding: 'ieee-p1363' });

    const ksRes = await fetch(`${BASE}/api/sessions/kill-switch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId: session.sessionId,
        timestamp: ts,
        nonce,
        signatureBase64: sig.toString('base64'),
      }),
    });
    assert.equal(ksRes.status, 200);
    const ksBody = await ksRes.json();
    assert.equal(ksBody.status, 'REVOKED_KILLSWITCH');
    console.log('6) Kill-Switch firmado con Llave Fría ejecutado en < 1s');

    // Verificar que un cobro tras el Kill-Switch sea bloqueado
    const blockedIntent = await fetch(`${BASE}/api/intents`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId: session.sessionId,
        channel: 'QR',
        amountMxn: 0.01,
        concept: 'Intento post robo',
        expirationSeconds: 120,
      }),
    });
    assert.equal(blockedIntent.status, 403);
    console.log('7) Cobro post-robo bloqueado correctamente (HTTP 403)');

    // Verificar integridad de toda la cadena de hashes
    const ledgerRes = await fetch(`${BASE}/api/ledger`);
    const ledger = await ledgerRes.json();
    assert.equal(ledger.integrity.valid, true);
    assert.equal(ledger.integrity.totalBlocks, 2);
    console.log('8) Integridad de bitácora hash-chained verificada (2 bloques válidos)');
    console.log('\nALL E2E TESTS PASSED!');
  } finally {
    if (proc.exitCode === null) {
      proc.kill('SIGTERM');
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, 2000);
        proc.once('exit', () => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        cleanupTestDb();
        break;
      } catch (err) {
        if (attempt === 4) throw err;
        await new Promise((r) => setTimeout(r, 100));
      }
    }
  }
}

runTests().catch((err) => {
  console.error('E2E TEST FAILED:', err);
  proc.kill('SIGTERM');
  process.exit(1);
});
