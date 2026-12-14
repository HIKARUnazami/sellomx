import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import {
  applyDeferredPaymentCents,
  buildCodiGroupedChainCents,
  calculateTipAndTotalCents,
  splitAmountEquallyCents,
} from '../dist/utils/splitMath.js';

const TEST_PORT = 3098;
const BASE = `http://127.0.0.1:${TEST_PORT}`;
const TEST_DB = path.resolve('./data/adversarial_test.db');
const TEST_WEBHOOK_SECRET_RAW = crypto.randomBytes(32);
const TEST_WEBHOOK_SECRET = `whsec_${TEST_WEBHOOK_SECRET_RAW.toString('base64')}`;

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
    PEY_WEBHOOK_SECRET: TEST_WEBHOOK_SECRET,
    SERVER_PEPPER: 'test_pepper_adversarial_v2_0123456789abcdef',
    HASH_SALT: 'test_salt_adversarial_v2_fedcba9876543210',
    RECOVERY_TIMELOCK_SECONDS: '1',
    RATE_LIMIT_MAX: '5000',
    RATE_LIMIT_SENSITIVE_MAX: '5000',
    SQLITE_PATH: TEST_DB,
  },
  stdio: 'pipe',
});

async function waitForHealth() {
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(`${BASE}/api/health`);
      if (res.ok) return await res.json();
    } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('Backend adversarial no arrancó a tiempo');
}

function signColdAction(privateKey, action, sessionId, timestampOffsetSec = 0) {
  const ts = Math.floor(Date.now() / 1000) + timestampOffsetSec;
  const nonce = crypto.randomBytes(12).toString('hex');
  const message = `${action}|${sessionId}|${ts}|${nonce}`;
  const sig = crypto.sign('sha256', Buffer.from(message, 'utf8'), { key: privateKey, dsaEncoding: 'ieee-p1363' });
  return { timestamp: ts, nonce, signatureBase64: sig.toString('base64') };
}

function buildSignedWebhookRequest(payloadObj, webhookId = `msg_${crypto.randomBytes(8).toString('hex')}`) {
  const rawBody = JSON.stringify(payloadObj);
  const ts = String(Math.floor(Date.now() / 1000));
  const signedContent = `${webhookId}.${ts}.${rawBody}`;
  const sigBase64 = crypto.createHmac('sha256', TEST_WEBHOOK_SECRET_RAW).update(signedContent, 'utf8').digest('base64');
  return {
    rawBody,
    headers: {
      'Content-Type': 'application/json',
      'webhook-id': webhookId,
      'webhook-timestamp': ts,
      'webhook-signature': `v1,${sigBase64}`,
    },
  };
}

async function createSession(
  alias,
  duressPin = '9999',
  sectorId = 'SEC_REPARTO',
  guardianPubKeyJwk = undefined,
  extra = {}
) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const coldPubKeyJwk = publicKey.export({ format: 'jwk' });
  const res = await fetch(`${BASE}/api/sessions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      alias,
      aliasLabel: 'Sucursal Adversarial',
      sectorId,
      coldPubKeyJwk,
      guardianPubKeyJwk,
      duressPin,
      privacyAccepted: true,
      ...extra,
    }),
  });
  assert.equal(res.status, 201);
  return { session: await res.json(), privateKey, publicKey };
}

async function runAdversarialSuite() {
  try {
    // 01. health_and_ed25519_pubkey
    const health = await waitForHealth();
    assert.equal(health.ok, true);
    assert.equal(health.version, '1.0.0');
    assert.equal(health.ledgerIntegrity.valid, true);
    assert.ok(health.serverPublicKeyPem.includes('BEGIN PUBLIC KEY'));
    console.log('01) health_and_ed25519_pubkey PASS');

    // 02. sector_policy_defaults_cmp01
    const secRes = await fetch(`${BASE}/api/policies/sectors`);
    assert.equal(secRes.status, 200);
    const secBody = await secRes.json();
    assert.equal(secBody.sectors.length, 5);
    assert.equal(secBody.sectors[0].sectorId, 'SEC_REPARTO');
    assert.equal(secBody.sectors[0].maxTxAmountMxn, 1500);
    console.log('02) sector_policy_defaults_cmp01 PASS');

    // 03. enroll_salted_pepper_zero_pii
    const rawAlias = '5511223344';
    const rawDuress = '7788';
    const { session: s1, privateKey: priv1 } = await createSession(rawAlias, rawDuress, 'SEC_REPARTO');
    const inspectDb = new Database(TEST_DB, { readonly: true });
    const sessionRow = inspectDb.prepare('SELECT * FROM device_sessions WHERE session_id = ?').get(s1.sessionId);
    const serializedRow = JSON.stringify(sessionRow);
    assert.equal(serializedRow.includes(rawAlias), false);
    assert.equal(serializedRow.includes(rawDuress), false);
    assert.ok(sessionRow.duress_pin_salt && sessionRow.duress_pin_salt.length === 32);
    inspectDb.close();
    console.log('03) enroll_salted_pepper_zero_pii PASS');

    // 04. pair_field_terminal_no_coldkey
    const pairSigned = signColdAction(priv1, 'PAIR_TERMINAL', s1.sessionId);
    const pairRes = await fetch(`${BASE}/api/sessions/${s1.sessionId}/pair-terminal`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ terminalLabel: 'Repartidor-01', ...pairSigned }),
    });
    assert.equal(pairRes.status, 201);
    const paired = await pairRes.json();
    assert.ok(paired.terminalSecret.startsWith('smx_term_'));

    const intentViaTerminalRes = await fetch(`${BASE}/api/intents`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${paired.terminalSecret}`,
      },
      body: JSON.stringify({
        sessionId: s1.sessionId,
        channel: 'QR',
        amountMxn: 100,
        concept: 'Pedido ruta',
        expirationSeconds: 120,
      }),
    });
    assert.equal(intentViaTerminalRes.status, 201);
    const intent1 = await intentViaTerminalRes.json();

    const adminBlockedRes = await fetch(`${BASE}/api/incidents/duplicates`, {
      headers: { Authorization: `Bearer ${paired.terminalSecret}` },
    });
    assert.equal(adminBlockedRes.status, 403);
    console.log('04) pair_field_terminal_no_coldkey PASS');

    // 05. terminal_cannot_escalate_limits
    const overMaxTx = await fetch(`${BASE}/api/intents`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${paired.terminalSecret}`,
      },
      body: JSON.stringify({
        sessionId: s1.sessionId,
        channel: 'QR',
        amountMxn: 1501,
        concept: 'Excede tope',
      }),
    });
    assert.equal(overMaxTx.status, 403);

    // Consumir cupo horario (4500) con 3 cobros de 1450 (100 + 4350 = 4450) y probar +100 -> 403
    for (let k = 0; k < 3; k++) {
      const okStep = await fetch(`${BASE}/api/intents`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${paired.terminalSecret}` },
        body: JSON.stringify({ sessionId: s1.sessionId, channel: 'QR', amountMxn: 1450, concept: `Ruta ${k}` }),
      });
      assert.equal(okStep.status, 201);
    }
    const overHourly = await fetch(`${BASE}/api/intents`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${paired.terminalSecret}` },
      body: JSON.stringify({ sessionId: s1.sessionId, channel: 'QR', amountMxn: 100, concept: 'Excede horario' }),
    });
    assert.equal(overHourly.status, 403);
    console.log('05) terminal_cannot_escalate_limits PASS');

    // 06. webhook_hmac_invalid_sig_rejected
    const badWh = buildSignedWebhookRequest({
      type: 'codi.qr.payment_received',
      transactionId: '01BADSIG000000000000000001',
      codiQrId: intent1.codiQrId,
      numRef: intent1.numRef,
      amount: 100,
      datePaid: Math.floor(Date.now() / 1000),
      metadata: { trackingKey: 'CEP-BAD-01', externalMetadata: { ephemeralIntentId: intent1.intentId } },
    });
    const lastChar = badWh.headers['webhook-signature'].slice(-1);
    const flipped = lastChar === 'A' ? 'B' : 'A';
    badWh.headers['webhook-signature'] = badWh.headers['webhook-signature'].slice(0, -1) + flipped;
    const badWhRes = await fetch(`${BASE}/api/webhooks/pey`, {
      method: 'POST',
      headers: badWh.headers,
      body: badWh.rawBody,
    });
    assert.equal(badWhRes.status, 401);
    console.log('06) webhook_hmac_invalid_sig_rejected PASS');

    // 07. webhook_replay_same_id_idempotent
    const replayPayload = {
      type: 'codi.qr.payment_received',
      transactionId: '01REPLAYTX0000000000000001',
      codiQrId: intent1.codiQrId,
      numRef: intent1.numRef,
      amount: 100,
      datePaid: Math.floor(Date.now() / 1000),
      metadata: { trackingKey: 'BANXICO-CEP-REPLAY-01', externalMetadata: { ephemeralIntentId: intent1.intentId } },
    };
    const whReplay1 = buildSignedWebhookRequest(replayPayload, 'wh_fixed_id_007');
    const r1 = await fetch(`${BASE}/api/webhooks/pey`, { method: 'POST', headers: whReplay1.headers, body: whReplay1.rawBody });
    assert.equal(r1.status, 200);
    const r1Body = await r1.json();
    assert.equal(r1Body.ledgerStatus, 'SETTLED');

    const whReplay2 = buildSignedWebhookRequest(replayPayload, 'wh_fixed_id_007');
    const r2 = await fetch(`${BASE}/api/webhooks/pey`, { method: 'POST', headers: whReplay2.headers, body: whReplay2.rawBody });
    assert.equal(r2.status, 200);
    const r2Body = await r2.json();
    assert.equal(r2Body.idempotentReplay, true);
    const ledgerAfterReplay = await (await fetch(`${BASE}/api/ledger`)).json();
    assert.equal(ledgerAfterReplay.integrity.totalBlocks, 1);
    console.log('07) webhook_replay_same_id_idempotent PASS');

    // 08. race_condition_concurrent_double_pay
    const { session: sRace } = await createSession('5599887766', '1111', 'SEC_EVENTOS');
    const raceIntentRes = await fetch(`${BASE}/api/intents`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId: sRace.sessionId, channel: 'QR', amountMxn: 450, concept: 'Boleto VIP' }),
    });
    assert.equal(raceIntentRes.status, 201);
    const raceIntent = await raceIntentRes.json();

    const whRaceA = buildSignedWebhookRequest(
      {
        type: 'codi.qr.payment_received',
        transactionId: '01RACETX00000000000000000A',
        codiQrId: raceIntent.codiQrId,
        numRef: raceIntent.numRef,
        amount: 450,
        datePaid: Math.floor(Date.now() / 1000),
        metadata: { trackingKey: 'BANXICO-CEP-RACE-A', externalMetadata: { ephemeralIntentId: raceIntent.intentId } },
      },
      'wh_race_a'
    );
    const whRaceB = buildSignedWebhookRequest(
      {
        type: 'codi.qr.payment_received',
        transactionId: '01RACETX00000000000000000B',
        codiQrId: raceIntent.codiQrId,
        numRef: raceIntent.numRef,
        amount: 450,
        datePaid: Math.floor(Date.now() / 1000),
        metadata: { trackingKey: 'BANXICO-CEP-RACE-B', externalMetadata: { ephemeralIntentId: raceIntent.intentId } },
      },
      'wh_race_b'
    );

    const [resA, resB] = await Promise.all([
      fetch(`${BASE}/api/webhooks/pey`, { method: 'POST', headers: whRaceA.headers, body: whRaceA.rawBody }).then((r) => r.json()),
      fetch(`${BASE}/api/webhooks/pey`, { method: 'POST', headers: whRaceB.headers, body: whRaceB.rawBody }).then((r) => r.json()),
    ]);
    const statuses = [resA.ledgerStatus, resB.ledgerStatus].sort();
    assert.deepEqual(statuses, ['DUPLICATE_FLAGGED', 'SETTLED']);
    assert.equal([resA.deliveryAuthorized, resB.deliveryAuthorized].filter(Boolean).length, 1);
    console.log('08) race_condition_concurrent_double_pay PASS');

    // 09. duplicate_incident_cep_created
    const incRes = await fetch(`${BASE}/api/incidents/duplicates`);
    assert.equal(incRes.status, 200);
    const incBody = await incRes.json();
    assert.ok(incBody.incidents.length >= 1);
    assert.equal(incBody.incidents[0].status, 'OPEN');
    assert.ok(incBody.incidents[0].tracking_key_spei.startsWith('BANXICO-CEP-RACE-'));
    console.log('09) duplicate_incident_cep_created PASS');

    // 10. killswitch_bad_signature_rejected
    const ksBad = signColdAction(priv1, 'REVOKE_SESSION', s1.sessionId);
    const ksSigBuf = Buffer.from(ksBad.signatureBase64, 'base64');
    ksSigBuf[0] ^= 0x01;
    ksBad.signatureBase64 = ksSigBuf.toString('base64');
    const ksBadRes = await fetch(`${BASE}/api/sessions/kill-switch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId: s1.sessionId, ...ksBad }),
    });
    assert.equal(ksBadRes.status, 401);
    const s1AfterBad = await (await fetch(`${BASE}/api/sessions/${s1.sessionId}`)).json();
    assert.equal(s1AfterBad.status, 'ACTIVE');
    console.log('10) killswitch_bad_signature_rejected PASS');

    // 11. killswitch_stale_timestamp_rejected
    const ksStale = signColdAction(priv1, 'REVOKE_SESSION', s1.sessionId, -120);
    const ksStaleRes = await fetch(`${BASE}/api/sessions/kill-switch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId: s1.sessionId, ...ksStale }),
    });
    assert.equal(ksStaleRes.status, 400);
    console.log('11) killswitch_stale_timestamp_rejected PASS');

    // 12. killswitch_replay_nonce_rejected
    const ksOk = signColdAction(priv1, 'REVOKE_SESSION', s1.sessionId);
    const ksOkRes = await fetch(`${BASE}/api/sessions/kill-switch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId: s1.sessionId, ...ksOk }),
    });
    assert.equal(ksOkRes.status, 200);
    assert.equal((await ksOkRes.json()).status, 'REVOKED_KILLSWITCH');

    const ksReplayRes = await fetch(`${BASE}/api/sessions/kill-switch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId: s1.sessionId, ...ksOk }),
    });
    assert.equal(ksReplayRes.status, 409);
    assert.equal((await ksReplayRes.json()).code, 'REPLAY_DETECTED');
    console.log('12) killswitch_replay_nonce_rejected PASS');

    // 13. guardian_key_can_revoke_session
    const guardianPair = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    const guardianPubJwk = guardianPair.publicKey.export({ format: 'jwk' });
    const { session: sGuard, privateKey: privGuardOwner } = await createSession('5533445566', '2222', 'SEC_SERVICIOS');

    const regSigned = signColdAction(privGuardOwner, 'REGISTER_GUARDIAN', sGuard.sessionId);
    const regRes = await fetch(`${BASE}/api/sessions/${sGuard.sessionId}/guardian`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ guardianPubKeyJwk: guardianPubJwk, ...regSigned }),
    });
    assert.equal(regRes.status, 200);

    const gSignedKs = signColdAction(guardianPair.privateKey, 'REVOKE_SESSION', sGuard.sessionId);
    const t0 = performance.now();
    const gKsRes = await fetch(`${BASE}/api/sessions/kill-switch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId: sGuard.sessionId, ...gSignedKs }),
    });
    const gElapsedMs = performance.now() - t0;
    assert.equal(gKsRes.status, 200);
    const gKsBody = await gKsRes.json();
    assert.equal(gKsBody.actor, 'GUARDIAN_KEY');
    assert.ok(gElapsedMs < 200);
    console.log(`13) guardian_key_can_revoke_session PASS (${gElapsedMs.toFixed(2)} ms)`);

    // 14. clabe_microtx_recovery_flow
    const recAlias = '5544332211';
    const { session: sRec } = await createSession(recAlias, '3333', 'SEC_REPARTO');
    const chalRes = await fetch(`${BASE}/api/recovery/clabe-challenge`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId: sRec.sessionId, ownerAlias: recAlias }),
    });
    assert.equal(chalRes.status, 201);
    const chal = await chalRes.json();
    assert.ok(chal.nonceConcept.startsWith('REC-SELLOMX-'));

    const whRec = buildSignedWebhookRequest({
      type: 'codi.qr.payment_received',
      transactionId: '01RECTX0000000000000000001',
      codiQrId: chal.codiQrId,
      numRef: chal.numRef,
      amount: 0.01,
      datePaid: Math.floor(Date.now() / 1000),
      metadata: {
        trackingKey: 'BANXICO-CEP-REC-001',
        externalMetadata: { recoveryChallengeId: chal.challengeId, nonceConcept: chal.nonceConcept },
      },
    });
    const whRecRes = await fetch(`${BASE}/api/webhooks/pey`, {
      method: 'POST',
      headers: whRec.headers,
      body: whRec.rawBody,
    });
    assert.equal(whRecRes.status, 200);
    assert.equal((await whRecRes.json()).ledgerStatus, 'CLABE_RECOVERY_VERIFIED');
    const sRecAfter = await (await fetch(`${BASE}/api/sessions/${sRec.sessionId}`)).json();
    assert.equal(sRecAfter.status, 'REVOKED_CLABE_RECOVERY');
    console.log('14) clabe_microtx_recovery_flow PASS');

    // 15. duress_pin_silent_lock_scrypt
    const { session: sDur } = await createSession('5577665544', '4321', 'SEC_CAMPO_B2B');
    const durIntentRes = await fetch(`${BASE}/api/intents`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId: sDur.sessionId,
        channel: 'QR',
        amountMxn: 10,
        concept: 'Cobro bajo coaccion',
        duressCheckPin: '4321',
      }),
    });
    assert.equal(durIntentRes.status, 403);
    assert.equal((await durIntentRes.json()).status, 'DURESS_LOCKED');

    const durDb = new Database(TEST_DB, { readonly: true });
    const durRow = durDb.prepare('SELECT duress_pin_hash, duress_pin_salt, status FROM device_sessions WHERE session_id = ?').get(sDur.sessionId);
    assert.equal(durRow.status, 'DURESS_LOCKED');
    assert.equal(durRow.duress_pin_hash.includes('4321'), false);
    assert.equal(durRow.duress_pin_hash.length, 64);
    durDb.close();
    console.log('15) duress_pin_silent_lock_scrypt PASS');

    // 16. sqlite_1byte_tamper_detected
    const ledgerValidBefore = await (await fetch(`${BASE}/api/ledger`)).json();
    assert.equal(ledgerValidBefore.integrity.valid, true);

    const tamperDb = new Database(TEST_DB);
    tamperDb.prepare('UPDATE audit_ledger_blocks SET amount_mxn = 9999 WHERE block_index = 1').run();
    tamperDb.close();

    const ledgerTampered = await (await fetch(`${BASE}/api/ledger`)).json();
    assert.equal(ledgerTampered.integrity.valid, false);
    assert.equal(ledgerTampered.integrity.brokenAtBlock, 1);
    console.log('16) sqlite_1byte_tamper_detected PASS');

    // Restaurar bloque 1 tras prueba de manipulación para continuar pruebas de solo lectura
    const restoreDb = new Database(TEST_DB);
    restoreDb.prepare('UPDATE audit_ledger_blocks SET amount_mxn = 100 WHERE block_index = 1').run();
    restoreDb.close();
    const ledgerRestored = await (await fetch(`${BASE}/api/ledger`)).json();
    assert.equal(ledgerRestored.integrity.valid, true);

    // 17. shift_cut_json_signed_ed25519
    const cutJsonRes = await fetch(`${BASE}/api/reports/shift-cut`);
    assert.equal(cutJsonRes.status, 200);
    assert.equal(cutJsonRes.headers.get('cache-control'), 'no-store');
    const cutJson = await cutJsonRes.json();
    assert.equal(cutJson.totalSettledCount, 2);
    assert.equal(cutJson.totalSettledMxn, 550);
    assert.equal(cutJson.totalDuplicateFlaggedCount, 1);
    assert.equal(cutJson.cfdiPaymentFormCode, '03');
    assert.equal(cutJson.ledgerIntegrity.valid, true);
    assert.ok(Array.isArray(cutJson.rows) && cutJson.rows.length === 4);

    const { cutSignatureEd25519, ...canonicalSummary } = cutJson;
    assert.ok(typeof cutSignatureEd25519 === 'string' && cutSignatureEd25519.length > 20);
    const srvPubKey = crypto.createPublicKey(health.serverPublicKeyPem);
    const sigOk = crypto.verify(
      null,
      Buffer.from(JSON.stringify(canonicalSummary), 'utf8'),
      srvPubKey,
      Buffer.from(cutSignatureEd25519, 'base64')
    );
    assert.equal(sigOk, true);
    console.log('17) shift_cut_json_signed_ed25519 PASS');

    // 18. shift_cut_csv_formula_injection_neutralized
    const { session: sCsv } = await createSession('5566778899', '8888', 'SEC_REPARTO');
    const injIntentRes = await fetch(`${BASE}/api/intents`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId: sCsv.sessionId,
        channel: 'QR',
        amountMxn: 25,
        concept: "=CMD|' /C calc'!A0",
        expirationSeconds: 120,
      }),
    });
    assert.equal(injIntentRes.status, 201);
    const injIntent = await injIntentRes.json();

    const whInj = buildSignedWebhookRequest(
      {
        type: 'codi.qr.payment_received',
        transactionId: '01CSVINJTX0000000000000001',
        codiQrId: injIntent.codiQrId,
        numRef: injIntent.numRef,
        amount: 25,
        datePaid: Math.floor(Date.now() / 1000),
        metadata: {
          trackingKey: 'BANXICO-CEP-CSV-INJ-01',
          externalMetadata: { ephemeralIntentId: injIntent.intentId },
        },
      },
      'wh_csv_inj_01'
    );
    const whInjRes = await fetch(`${BASE}/api/webhooks/pey`, {
      method: 'POST',
      headers: whInj.headers,
      body: whInj.rawBody,
    });
    assert.equal(whInjRes.status, 200);

    const cutCsvRes = await fetch(`${BASE}/api/reports/shift-cut?format=csv`);
    assert.equal(cutCsvRes.status, 200);
    assert.equal(cutCsvRes.headers.get('cache-control'), 'no-store');
    assert.ok((cutCsvRes.headers.get('content-type') || '').includes('text/csv'));
    assert.ok((cutCsvRes.headers.get('content-disposition') || '').includes('sellomx_corte_cep_'));

    const csvBuf = Buffer.from(await cutCsvRes.arrayBuffer());
    assert.equal(csvBuf[0], 0xef);
    assert.equal(csvBuf[1], 0xbb);
    assert.equal(csvBuf[2], 0xbf);
    const csvText = csvBuf.slice(3).toString('utf8');
    const firstLine = csvText.split(/\r?\n/)[0];
    assert.equal(
      firstLine,
      'registro_num,fecha_utc,fecha_cdmx,estado,monto_mxn,clave_cep_banxico,forma_pago_cfdi,canal,concepto,folio_pey,hash_bloque_sha256,cadena_integra'
    );
    assert.ok(csvText.includes('BANXICO-CEP-CSV-INJ-01'));
    assert.ok(csvText.includes("'=CMD|' /C calc'!A0"));
    assert.equal(csvText.includes(',=CMD'), false);
    console.log('18) shift_cut_csv_formula_injection_neutralized PASS');

    // G4. Benchmark SLA Kill-Switch E2E (n = 80, p95 < 20 ms)
    const latencies = [];
    for (let i = 0; i < 80; i++) {
      const { session: sb, privateKey: pb } = await createSession(`558800${String(i).padStart(4, '0')}`);
      const payload = signColdAction(pb, 'REVOKE_SESSION', sb.sessionId);
      const start = performance.now();
      const res = await fetch(`${BASE}/api/sessions/kill-switch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: sb.sessionId, ...payload }),
      });
      const elapsed = performance.now() - start;
      assert.equal(res.status, 200);
      latencies.push(elapsed);
    }
    latencies.sort((a, b) => a - b);
    const p50 = latencies[Math.floor(latencies.length * 0.5)];
    const p95 = latencies[Math.floor(latencies.length * 0.95)];
    const p99 = latencies[Math.floor(latencies.length * 0.99)];
    console.log(`G4 BENCHMARK (n=80): p50=${p50.toFixed(2)}ms, p95=${p95.toFixed(2)}ms, p99=${p99.toFixed(2)}ms`);
    assert.ok(p95 < 20, `p95 (${p95.toFixed(2)} ms) superó el umbral de 20 ms`);

    // 19. split_math_cent_precision_zero_drift
    const parts100 = splitAmountEquallyCents(10000, 3);
    assert.deepEqual(parts100, [3334, 3333, 3333]);
    assert.equal(
      parts100.reduce((a, b) => a + b, 0),
      10000
    );
    const tipCheck = calculateTipAndTotalCents(333.33, 15);
    assert.equal(tipCheck.subtotalCents, 33333);
    assert.equal(tipCheck.tipCents, 5000);
    assert.equal(tipCheck.totalCents, 38333);
    assert.equal(tipCheck.totalMxn, 383.33);
    const parts383 = splitAmountEquallyCents(tipCheck.totalCents, 4);
    assert.deepEqual(parts383, [9584, 9583, 9583, 9583]);
    assert.equal(
      parts383.reduce((a, b) => a + b, 0),
      38333
    );
    console.log('19) split_math_cent_precision_zero_drift PASS');

    // 20. parallel_split_orders_independent_ephemeral_keys
    const { session: splitSession } = await createSession(
      '5519200001',
      '9999',
      'SEC_REPARTO',
      undefined,
      { maxTxAmountMxn: 8000, hourlyLimitMxn: 20000 }
    );
    const splitResponses = await Promise.all(
      [1, 2, 3, 4].map((idx) =>
        fetch(`${BASE}/api/intents`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sessionId: splitSession.sessionId,
            channel: 'QR',
            amountMxn: 100.0,
            concept: `Mesa 8 · ${idx}/4`,
          }),
        })
      )
    );
    const splitIntents = await Promise.all(
      splitResponses.map(async (r) => {
        assert.equal(r.status, 201);
        return await r.json();
      })
    );
    const uniqueIntentIds = new Set(splitIntents.map((i) => i.intentId));
    const uniqueQrIds = new Set(splitIntents.map((i) => i.codiQrId));
    assert.equal(uniqueIntentIds.size, 4);
    assert.equal(uniqueQrIds.size, 4);

    // Liquidar 3 órdenes y dejar la 4ª pendiente sin contaminación cruzada
    for (let i = 0; i < 3; i++) {
      const signed = buildSignedWebhookRequest({
        type: 'codi.qr.payment_received',
        transactionId: `pey_split_${i}_${crypto.randomBytes(4).toString('hex')}`,
        codiQrId: splitIntents[i].codiQrId,
        numRef: splitIntents[i].numRef,
        amount: splitIntents[i].amountMxn,
        datePaid: Math.floor(Date.now() / 1000),
        metadata: {
          trackingKey: `BANXICO-CEP-SPLIT-0${i + 1}`,
          externalMetadata: { ephemeralIntentId: splitIntents[i].intentId },
        },
      });
      const whRes = await fetch(`${BASE}/api/webhooks/pey`, {
        method: 'POST',
        headers: signed.headers,
        body: signed.rawBody,
      });
      assert.equal(whRes.status, 200);
      const whJson = await whRes.json();
      assert.equal(whJson.ledgerStatus, 'SETTLED');
    }
    const checkAllIntents = await fetch(`${BASE}/api/intents`).then((r) => r.json());
    const byId = new Map(checkAllIntents.map((i) => [i.intent_id, i]));
    assert.equal(byId.get(splitIntents[0].intentId).status, 'SETTLED');
    assert.equal(byId.get(splitIntents[1].intentId).status, 'SETTLED');
    assert.equal(byId.get(splitIntents[2].intentId).status, 'SETTLED');
    assert.equal(byId.get(splitIntents[3].intentId).status, 'PENDING');
    console.log('20) parallel_split_orders_independent_ephemeral_keys PASS');

    // 21. peak_batch_topup_20_concurrent_releases
    const { session: topupSession } = await createSession(
      '5519210002',
      '9999',
      'SEC_REPARTO',
      undefined,
      { maxTxAmountMxn: 8000, hourlyLimitMxn: 20000 }
    );
    const topupCreated = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        fetch(`${BASE}/api/intents`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sessionId: topupSession.sessionId,
            channel: 'QR',
            amountMxn: 100.0,
            concept: `Abono lote #${String(i + 1).padStart(2, '0')}`,
          }),
        }).then(async (r) => {
          assert.equal(r.status, 201);
          return await r.json();
        })
      )
    );
    const batchCeps = [];
    await Promise.all(
      topupCreated.map(async (intent, idx) => {
        const cep = `BANXICO-CEP-PEAK-${String(idx + 1).padStart(3, '0')}`;
        batchCeps.push(cep);
        const signed = buildSignedWebhookRequest({
          type: 'codi.qr.payment_received',
          transactionId: `pey_peak_${idx}_${crypto.randomBytes(4).toString('hex')}`,
          codiQrId: intent.codiQrId,
          numRef: intent.numRef,
          amount: intent.amountMxn,
          datePaid: Math.floor(Date.now() / 1000),
          metadata: {
            trackingKey: cep,
            externalMetadata: { ephemeralIntentId: intent.intentId },
          },
        });
        const whRes = await fetch(`${BASE}/api/webhooks/pey`, {
          method: 'POST',
          headers: signed.headers,
          body: signed.rawBody,
        });
        assert.equal(whRes.status, 200);
        const whJson = await whRes.json();
        assert.equal(whJson.ledgerStatus, 'SETTLED');
      })
    );
    const peakLedger = await fetch(`${BASE}/api/ledger`).then((r) => r.json());
    assert.equal(peakLedger.integrity.valid, true);
    const peakCutCsv = await fetch(`${BASE}/api/reports/shift-cut`).then((r) => r.text());
    for (const cep of batchCeps) {
      assert.ok(peakCutCsv.includes(cep), `Falta CEP ${cep} en corte CSV`);
    }
    console.log('21) peak_batch_topup_20_concurrent_releases PASS');

    // 22. shared_wifi_burst_rate_limit_resilience (default 240/min, no override)
    const RATE_PORT = 3097;
    const RATE_DB = path.resolve('./data/rate_limit_default_test.db');
    for (const f of [RATE_DB, `${RATE_DB}-wal`, `${RATE_DB}-shm`]) {
      if (fs.existsSync(f)) fs.rmSync(f, { force: true });
    }
    const cleanEnv = { ...process.env };
    delete cleanEnv.RATE_LIMIT_MAX;
    const rateProc = spawn(process.execPath, ['dist/server.js'], {
      env: {
        ...cleanEnv,
        PORT: String(RATE_PORT),
        ALLOW_LOCAL_SIMULATION: 'true',
        PEY_API_KEY: '',
        PEY_WEBHOOK_SECRET: TEST_WEBHOOK_SECRET,
        SERVER_PEPPER: 'test_pepper_rate_0123456789abcdef',
        HASH_SALT: 'test_salt_rate_fedcba9876543210',
        SQLITE_PATH: RATE_DB,
      },
      stdio: 'pipe',
    });
    try {
      for (let i = 0; i < 30; i++) {
        try {
          const h = await fetch(`http://127.0.0.1:${RATE_PORT}/api/health`);
          if (h.ok) break;
        } catch {}
        await new Promise((r) => setTimeout(r, 100));
      }
      const burst = await Promise.all(
        Array.from({ length: 40 }, (_, i) =>
          fetch(`http://127.0.0.1:${RATE_PORT}${i % 2 === 0 ? '/api/health' : '/api/intents'}`)
        )
      );
      for (const r of burst) {
        assert.equal(r.status, 200, `Expected 200 without 429 burst throttling, got ${r.status}`);
      }
      console.log('22) shared_wifi_burst_rate_limit_resilience PASS');
    } finally {
      if (rateProc.exitCode === null) {
        rateProc.kill('SIGTERM');
        await new Promise((resolve) => {
          const t = setTimeout(resolve, 1500);
          rateProc.once('exit', () => {
            clearTimeout(t);
            resolve();
          });
        });
      }
      for (const f of [RATE_DB, `${RATE_DB}-wal`, `${RATE_DB}-shm`]) {
        if (fs.existsSync(f)) fs.rmSync(f, { force: true });
      }
    }

    // 23. deferred_non_uniform_split_independent_tips_exact_cents
    const table3200Cents = 320000;
    const p1Def = applyDeferredPaymentCents(table3200Cents, 0, 140000, 15);
    assert.equal(p1Def.payerConsumptionCents, 140000);
    assert.equal(p1Def.tipCents, 21000);
    assert.equal(p1Def.payerTotalCents, 161000);
    assert.equal(p1Def.newRemainingCents, 180000);
    assert.equal(p1Def.isTableSettled, false);

    const p2Def = applyDeferredPaymentCents(table3200Cents, 140000, 80000, 10);
    assert.equal(p2Def.tipCents, 8000);
    assert.equal(p2Def.payerTotalCents, 88000);
    assert.equal(p2Def.newRemainingCents, 100000);
    assert.equal(p2Def.isTableSettled, false);

    const p3Def = applyDeferredPaymentCents(table3200Cents, 220000, 100000, 15);
    assert.equal(p3Def.tipCents, 15000);
    assert.equal(p3Def.payerTotalCents, 115000);
    assert.equal(p3Def.newRemainingCents, 0);
    assert.equal(p3Def.isTableSettled, true);

    assert.equal(p1Def.payerConsumptionCents + p2Def.payerConsumptionCents + p3Def.payerConsumptionCents, 320000);
    assert.equal(p1Def.tipCents + p2Def.tipCents + p3Def.tipCents, 44000);
    assert.equal(p1Def.payerTotalCents + p2Def.payerTotalCents + p3Def.payerTotalCents, 364000);

    assert.throws(
      () => applyDeferredPaymentCents(table3200Cents, 220000, 100001, 15),
      /PAYER_EXCEEDS_REMAINING_TABLE_CENTS/
    );
    console.log('23) deferred_non_uniform_split_independent_tips_exact_cents PASS');

    // 24. deferred_split_parallel_settlement_and_shift_cut
    const { session: defSession } = await createSession(
      '5519230001',
      '9999',
      'SEC_REPARTO',
      undefined,
      { maxTxAmountMxn: 8000, hourlyLimitMxn: 20000 }
    );
    const defSpecs = [
      { amountMxn: 1610.0, concept: 'Mesa 12 Dif · P1 +15%', cep: 'BANXICO-CEP-DIF-P1' },
      { amountMxn: 880.0, concept: 'Mesa 12 Dif · P2 +10%', cep: 'BANXICO-CEP-DIF-P2' },
      { amountMxn: 1150.0, concept: 'Mesa 12 Dif · P3 +15%', cep: 'BANXICO-CEP-DIF-P3' },
    ];
    const defCreated = await Promise.all(
      defSpecs.map((spec) =>
        fetch(`${BASE}/api/intents`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sessionId: defSession.sessionId,
            channel: 'QR',
            amountMxn: spec.amountMxn,
            concept: spec.concept,
          }),
        }).then(async (r) => {
          assert.equal(r.status, 201);
          return await r.json();
        })
      )
    );
    await Promise.all(
      defCreated.map(async (intent, idx) => {
        const signed = buildSignedWebhookRequest({
          type: 'codi.qr.payment_received',
          transactionId: `pey_def_${idx}_${crypto.randomBytes(4).toString('hex')}`,
          codiQrId: intent.codiQrId,
          numRef: intent.numRef,
          amount: intent.amountMxn,
          datePaid: Math.floor(Date.now() / 1000),
          metadata: {
            trackingKey: defSpecs[idx].cep,
            externalMetadata: { ephemeralIntentId: intent.intentId },
          },
        });
        const whRes = await fetch(`${BASE}/api/webhooks/pey`, {
          method: 'POST',
          headers: signed.headers,
          body: signed.rawBody,
        });
        assert.equal(whRes.status, 200);
        const whJson = await whRes.json();
        assert.equal(whJson.ledgerStatus, 'SETTLED');
      })
    );
    const defShiftJson = await fetch(`${BASE}/api/reports/shift-cut?format=json`).then((r) => r.json());
    const defSettledRows = defShiftJson.rows.filter((r) =>
      defSpecs.some((s) => s.cep === r.trackingKeySpei)
    );
    assert.equal(defSettledRows.length, 3);
    const defSumMxn = defSettledRows.reduce((acc, r) => acc + Number(r.amountMxn || 0), 0);
    assert.equal(Number(defSumMxn.toFixed(2)), 3640.0);
    console.log('24) deferred_split_parallel_settlement_and_shift_cut PASS');

    // 25. codi_8000_grouped_chain_exact_reconciliation
    const chain12500 = buildCodiGroupedChainCents(1250000);
    assert.deepEqual(chain12500.chunksCents, [800000, 450000]);
    assert.equal(chain12500.totalChunks, 2);
    assert.equal(chain12500.sumCents, 1250000);
    assert.equal(chain12500.requiresGrouping, true);

    const chain18500 = buildCodiGroupedChainCents(1850050);
    assert.deepEqual(chain18500.chunksCents, [800000, 800000, 250050]);
    assert.equal(chain18500.totalChunks, 3);
    assert.equal(chain18500.sumCents, 1850050);
    assert.equal(chain18500.requiresGrouping, true);

    const { session: grpSession } = await createSession(
      '5519250001',
      '9999',
      'SEC_REPARTO',
      undefined,
      { maxTxAmountMxn: 8000, hourlyLimitMxn: 20000 }
    );
    const grpSpecs = [
      { amountMxn: 8000.0, concept: '[GRP-8001] Mesa Posada · Exh 1/2', cep: 'BANXICO-CEP-GRP8001-1' },
      { amountMxn: 4500.0, concept: '[GRP-8001] Mesa Posada · Exh 2/2', cep: 'BANXICO-CEP-GRP8001-2' },
    ];
    const grpCreated = await Promise.all(
      grpSpecs.map((spec) =>
        fetch(`${BASE}/api/intents`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sessionId: grpSession.sessionId,
            channel: 'QR',
            amountMxn: spec.amountMxn,
            concept: spec.concept,
          }),
        }).then(async (r) => {
          assert.equal(r.status, 201);
          return await r.json();
        })
      )
    );
    await Promise.all(
      grpCreated.map(async (intent, idx) => {
        const signed = buildSignedWebhookRequest({
          type: 'codi.qr.payment_received',
          transactionId: `pey_grp_${idx}_${crypto.randomBytes(4).toString('hex')}`,
          codiQrId: intent.codiQrId,
          numRef: intent.numRef,
          amount: intent.amountMxn,
          datePaid: Math.floor(Date.now() / 1000),
          metadata: {
            trackingKey: grpSpecs[idx].cep,
            externalMetadata: { ephemeralIntentId: intent.intentId },
          },
        });
        const whRes = await fetch(`${BASE}/api/webhooks/pey`, {
          method: 'POST',
          headers: signed.headers,
          body: signed.rawBody,
        });
        assert.equal(whRes.status, 200);
        const whJson = await whRes.json();
        assert.equal(whJson.ledgerStatus, 'SETTLED');
      })
    );
    const grpShiftJson = await fetch(`${BASE}/api/reports/shift-cut?format=json`).then((r) => r.json());
    const grpRows = grpShiftJson.rows.filter((r) => String(r.concept || '').includes('[GRP-8001]'));
    assert.equal(grpRows.length, 2);
    assert.ok(grpRows.some((r) => r.trackingKeySpei === 'BANXICO-CEP-GRP8001-1'));
    assert.ok(grpRows.some((r) => r.trackingKeySpei === 'BANXICO-CEP-GRP8001-2'));
    const grpSumMxn = grpRows.reduce((acc, r) => acc + Number(r.amountMxn || 0), 0);
    assert.equal(Number(grpSumMxn.toFixed(2)), 12500.0);
    const grpCsv = await fetch(`${BASE}/api/reports/shift-cut?format=csv`).then((r) => r.text());
    assert.ok(grpCsv.includes('[GRP-8001]'));
    console.log('25) codi_8000_grouped_chain_exact_reconciliation PASS');

    console.log('\nALL 25 ADVERSARIAL TESTS + BENCHMARK PASSED!');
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

runAdversarialSuite().catch((err) => {
  console.error('ADVERSARIAL SUITE FAILED:', err);
  if (proc.exitCode === null) proc.kill('SIGTERM');
  process.exit(1);
});
