import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { config } from './config';
import { sha256Hex, signLedgerBlock, verifyServerSignature } from './crypto';

const dbDir = path.dirname(path.resolve(config.sqlitePath));
fs.mkdirSync(dbDir, { recursive: true });

export const db = new Database(path.resolve(config.sqlitePath));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.pragma('busy_timeout = 5000');

db.exec(`
  CREATE TABLE IF NOT EXISTS device_sessions (
    session_id TEXT PRIMARY KEY,
    user_alias_hash TEXT NOT NULL,
    alias_label TEXT NOT NULL,
    cold_pubkey_jwk TEXT NOT NULL,
    duress_pin_hash TEXT NOT NULL,
    max_tx_amount_mxn REAL NOT NULL DEFAULT 500,
    hourly_limit_mxn REAL NOT NULL DEFAULT 1500,
    status TEXT NOT NULL DEFAULT 'ACTIVE',
    created_at INTEGER NOT NULL,
    revoked_at INTEGER
  );

  CREATE TABLE IF NOT EXISTS payment_intents (
    intent_id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    channel TEXT NOT NULL,
    codi_qr_id TEXT,
    qr_payload TEXT,
    num_ref TEXT NOT NULL,
    amount_mxn REAL NOT NULL,
    concept TEXT NOT NULL,
    ephemeral_nonce TEXT NOT NULL,
    hkdf_key_fingerprint TEXT NOT NULL,
    commitment_mac TEXT NOT NULL,
    server_signature TEXT NOT NULL,
    expires_at INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'PENDING',
    settled_tx_id TEXT,
    duplicate_attempts INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    FOREIGN KEY (session_id) REFERENCES device_sessions(session_id)
  );

  -- Bitácora Inmutable de Auditoría (Hash-Chained Ledger sin criptoactivos ni emisión de valor)
  CREATE TABLE IF NOT EXISTS audit_ledger_blocks (
    block_index INTEGER PRIMARY KEY AUTOINCREMENT,
    prev_hash TEXT NOT NULL,
    tx_id_pey TEXT NOT NULL UNIQUE,
    intent_id TEXT,
    tracking_key_spei TEXT NOT NULL,
    codi_qr_id TEXT NOT NULL,
    amount_mxn REAL NOT NULL,
    date_paid_unix INTEGER NOT NULL,
    event_status TEXT NOT NULL,
    server_sig_ed25519 TEXT NOT NULL,
    block_hash TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );

  -- Terminales delegadas emparejadas (separa oficina vs calle; nunca co-ubica .sellokey)
  CREATE TABLE IF NOT EXISTS paired_terminals (
    terminal_id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES device_sessions(session_id),
    terminal_label TEXT NOT NULL,
    credential_hash TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL DEFAULT 'ACTIVE',
    expires_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  );

  -- Anti-replay estricto para Kill-Switch y acciones firmadas por Llave Fría / Guardián
  CREATE TABLE IF NOT EXISTS signed_action_nonces (
    nonce TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    action_type TEXT NOT NULL,
    used_at INTEGER NOT NULL
  );

  -- Expedientes de doble pago (CMP-03: conciliación CEP sin custodia de fondos)
  CREATE TABLE IF NOT EXISTS duplicate_incidents (
    incident_id TEXT PRIMARY KEY,
    intent_id TEXT NOT NULL REFERENCES payment_intents(intent_id),
    original_tx_id TEXT NOT NULL,
    duplicate_tx_id TEXT NOT NULL UNIQUE,
    tracking_key_spei TEXT NOT NULL,
    amount_mxn REAL NOT NULL,
    status TEXT NOT NULL DEFAULT 'OPEN',
    merchant_note TEXT,
    created_at INTEGER NOT NULL,
    resolved_at INTEGER
  );

  -- Retos de recuperación por Prueba Bancaria Real (CMP-04 Nivel 2: $0.01 MXN)
  CREATE TABLE IF NOT EXISTS recovery_challenges (
    challenge_id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES device_sessions(session_id),
    nonce_concept TEXT NOT NULL UNIQUE,
    expected_amount_mxn REAL NOT NULL DEFAULT 0.01,
    unlock_after_unix INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'PENDING_MICRO_TX',
    verified_tracking_key TEXT,
    codi_qr_id TEXT,
    created_at INTEGER NOT NULL
  );

  -- Idempotencia estricta de webhooks por webhook-id (Standard Webhooks)
  CREATE TABLE IF NOT EXISTS processed_webhooks (
    webhook_id TEXT PRIMARY KEY,
    received_at INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_intents_codi_qr ON payment_intents(codi_qr_id);
  CREATE INDEX IF NOT EXISTS idx_intents_num_ref ON payment_intents(num_ref);
  CREATE INDEX IF NOT EXISTS idx_intents_session ON payment_intents(session_id);
  CREATE INDEX IF NOT EXISTS idx_terminals_session ON paired_terminals(session_id);
  CREATE INDEX IF NOT EXISTS idx_incidents_intent ON duplicate_incidents(intent_id);
  CREATE INDEX IF NOT EXISTS idx_recovery_session ON recovery_challenges(session_id);
`);

// Migración segura para bases de datos v1.0 existentes
const sessionColumns = (db.prepare('PRAGMA table_info(device_sessions)').all() as Array<{ name: string }>).map(
  (c) => c.name
);
if (!sessionColumns.includes('sector_id')) {
  db.exec(`ALTER TABLE device_sessions ADD COLUMN sector_id TEXT DEFAULT 'SEC_REPARTO';`);
}
if (!sessionColumns.includes('guardian_pubkey_jwk')) {
  db.exec(`ALTER TABLE device_sessions ADD COLUMN guardian_pubkey_jwk TEXT;`);
}
if (!sessionColumns.includes('duress_pin_salt')) {
  db.exec(`ALTER TABLE device_sessions ADD COLUMN duress_pin_salt TEXT;`);
}

export interface LedgerBlockRow {
  block_index: number;
  prev_hash: string;
  tx_id_pey: string;
  intent_id: string | null;
  tracking_key_spei: string;
  codi_qr_id: string;
  amount_mxn: number;
  date_paid_unix: number;
  event_status: string;
  server_sig_ed25519: string;
  block_hash: string;
  created_at: number;
}

const GENESIS_HASH = '0'.repeat(64);

function buildCanonicalBlockString(fields: {
  prev_hash: string;
  tx_id_pey: string;
  intent_id: string | null;
  tracking_key_spei: string;
  codi_qr_id: string;
  amount_mxn: number;
  date_paid_unix: number;
  event_status: string;
}): string {
  return [
    fields.prev_hash,
    fields.tx_id_pey,
    fields.intent_id || '',
    fields.tracking_key_spei,
    fields.codi_qr_id,
    fields.amount_mxn.toFixed(2),
    String(fields.date_paid_unix),
    fields.event_status,
  ].join('|');
}

export type LedgerEventStatus =
  | 'SETTLED'
  | 'DUPLICATE_FLAGGED'
  | 'BLOCKED_REVOKED'
  | 'CLABE_RECOVERY_VERIFIED';

export function appendLedgerBlockInTx(input: {
  txIdPey: string;
  intentId: string | null;
  trackingKeySpei: string;
  codiQrId: string;
  amountMxn: number;
  datePaidUnix: number;
  eventStatus: LedgerEventStatus;
}): LedgerBlockRow {
  const existing = db
    .prepare('SELECT * FROM audit_ledger_blocks WHERE tx_id_pey = ?')
    .get(input.txIdPey) as LedgerBlockRow | undefined;
  if (existing) return existing;

  const last = db
    .prepare('SELECT block_hash FROM audit_ledger_blocks ORDER BY block_index DESC LIMIT 1')
    .get() as { block_hash: string } | undefined;

  const prevHash = last ? last.block_hash : GENESIS_HASH;
  const canonical = buildCanonicalBlockString({
    prev_hash: prevHash,
    tx_id_pey: input.txIdPey,
    intent_id: input.intentId,
    tracking_key_spei: input.trackingKeySpei,
    codi_qr_id: input.codiQrId,
    amount_mxn: input.amountMxn,
    date_paid_unix: input.datePaidUnix,
    event_status: input.eventStatus,
  });

  const serverSig = signLedgerBlock(canonical);
  const blockHash = sha256Hex(`${canonical}|${serverSig}`);
  const now = Math.floor(Date.now() / 1000);

  const info = db
    .prepare(
      `INSERT INTO audit_ledger_blocks
       (prev_hash, tx_id_pey, intent_id, tracking_key_spei, codi_qr_id, amount_mxn, date_paid_unix, event_status, server_sig_ed25519, block_hash, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      prevHash,
      input.txIdPey,
      input.intentId,
      input.trackingKeySpei,
      input.codiQrId,
      input.amountMxn,
      input.datePaidUnix,
      input.eventStatus,
      serverSig,
      blockHash,
      now
    );

  return db
    .prepare('SELECT * FROM audit_ledger_blocks WHERE block_index = ?')
    .get(info.lastInsertRowid) as LedgerBlockRow;
}

export function appendLedgerBlock(input: {
  txIdPey: string;
  intentId: string | null;
  trackingKeySpei: string;
  codiQrId: string;
  amountMxn: number;
  datePaidUnix: number;
  eventStatus: LedgerEventStatus;
}): LedgerBlockRow {
  const tx = db.transaction(() => appendLedgerBlockInTx(input));
  return tx.immediate();
}

export function verifyLedgerIntegrity(): {
  valid: boolean;
  totalBlocks: number;
  brokenAtBlock: number | null;
  reason: string | null;
} {
  const rows = db
    .prepare('SELECT * FROM audit_ledger_blocks ORDER BY block_index ASC')
    .all() as LedgerBlockRow[];

  let expectedPrev = GENESIS_HASH;
  for (const row of rows) {
    if (row.prev_hash !== expectedPrev) {
      return {
        valid: false,
        totalBlocks: rows.length,
        brokenAtBlock: row.block_index,
        reason: 'Encadenamiento prev_hash roto',
      };
    }
    const canonical = buildCanonicalBlockString(row);
    const expectedHash = sha256Hex(`${canonical}|${row.server_sig_ed25519}`);
    if (row.block_hash !== expectedHash) {
      return {
        valid: false,
        totalBlocks: rows.length,
        brokenAtBlock: row.block_index,
        reason: 'Hash SHA-256 del bloque alterado',
      };
    }
    if (!verifyServerSignature(canonical, row.server_sig_ed25519)) {
      return {
        valid: false,
        totalBlocks: rows.length,
        brokenAtBlock: row.block_index,
        reason: 'Firma Ed25519 del bloque inválida',
      };
    }
    expectedPrev = row.block_hash;
  }

  return {
    valid: true,
    totalBlocks: rows.length,
    brokenAtBlock: null,
    reason: null,
  };
}
