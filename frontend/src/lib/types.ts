import { ColdKeyVaultFile } from './coldKeyCrypto';

export type UserRole = 'ADMIN_OFFICE' | 'FIELD_TERMINAL';
export type BusinessProfile = 'RESTAURANT' | 'COUNTER';

export interface SectorPolicy {
  sectorId: string;
  label: string;
  priority: 'P1_BEACHHEAD' | 'P2_EXPANSION';
  viabilityScore: number;
  maxTxAmountMxn: number;
  hourlyLimitMxn: number;
  ttlSeconds: number;
  defaultChannel: 'QR' | 'PUSH';
  description: string;
}

export interface SessionState {
  sessionId: string;
  userAliasHash: string;
  aliasLabel: string;
  sectorId?: string;
  hasGuardian?: boolean;
  maxTxAmountMxn: number;
  hourlyLimitMxn: number;
  status: 'ACTIVE' | 'REVOKED_KILLSWITCH' | 'DURESS_LOCKED' | 'REVOKED_CLABE_RECOVERY' | string;
  createdAt?: number;
  revokedAt?: number | null;
}

export interface PairedTerminalData {
  terminalId: string;
  sessionId: string;
  terminalLabel: string;
  terminalSecret: string;
  maxTxAmountMxn?: number;
  hourlyLimitMxn?: number;
  expiresAt: number;
  pairingPayload?: string;
}

export interface IntentItem {
  intentId: string;
  sessionId: string;
  channel: 'QR' | 'PUSH' | string;
  codiQrId: string;
  qrPayload: string;
  numRef: string;
  amountMxn: number;
  concept: string;
  hkdfKeyFingerprint: string;
  commitmentMac?: string;
  expiresAt: number;
  status: 'PENDING' | 'SETTLED' | 'DUPLICATE_FLAGGED' | 'BLOCKED_REVOKED' | 'EXPIRED' | string;
  settledTxId?: string | null;
  duplicateAttempts?: number;
  createdAt?: number;
  simulated?: boolean;
}

export interface LedgerBlock {
  block_index: number;
  prev_hash: string;
  tx_id_pey: string;
  intent_id: string | null;
  tracking_key_spei: string;
  codi_qr_id: string;
  amount_mxn: number;
  date_paid_unix: number;
  event_status: 'SETTLED' | 'DUPLICATE_FLAGGED' | 'BLOCKED_REVOKED' | 'CLABE_RECOVERY_VERIFIED' | string;
  server_sig_ed25519: string;
  block_hash: string;
  created_at: number;
}

export interface LedgerIntegrity {
  valid: boolean;
  totalBlocks: number;
  brokenAtBlock: number | null;
  reason: string | null;
}

export interface DuplicateIncident {
  incident_id: string;
  intent_id: string;
  original_tx_id: string;
  duplicate_tx_id: string;
  tracking_key_spei: string;
  amount_mxn: number;
  status: 'OPEN' | 'REFUND_CONFIRMED_BY_MERCHANT' | string;
  merchant_note: string | null;
  created_at: number;
  resolved_at: number | null;
}

export interface RecoveryChallenge {
  challengeId: string;
  sessionId: string;
  nonceConcept: string;
  expectedAmountMxn: number;
  unlockAfterUnix: number;
  codiQrId: string;
  qrPayload: string;
  numRef: string;
  simulated: boolean;
}

export interface HealthResponse {
  ok: boolean;
  service: string;
  version?: string;
  mode: 'PEY_PRODUCTION' | 'LOCAL_SIMULATION' | string;
  serverPublicKeyPem: string;
  ledgerIntegrity: LedgerIntegrity;
}

export interface BannerState {
  type: 'ok' | 'warn' | 'err';
  text: string;
}

export interface ColdKeyFilePayload {
  sessionId: string;
  vault: ColdKeyVaultFile;
  kind?: 'OWNER_COLD_KEY' | 'GUARDIAN_KEY';
}
