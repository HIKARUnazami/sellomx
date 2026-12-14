import {
  DuplicateIncident,
  HealthResponse,
  IntentItem,
  LedgerBlock,
  LedgerIntegrity,
  PairedTerminalData,
  RecoveryChallenge,
  SectorPolicy,
  SessionState,
} from './types';

const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');

export async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return data as T;
}

export function getSseUrl(): string {
  return `${API_BASE}/api/events`;
}

export function fetchHealth(): Promise<HealthResponse> {
  return apiRequest<HealthResponse>('/api/health');
}

export async function fetchSectorPolicies(): Promise<SectorPolicy[]> {
  const res = await apiRequest<{ sectors: SectorPolicy[] }>('/api/policies/sectors');
  return res.sectors;
}

export function fetchLedger(): Promise<{ integrity: LedgerIntegrity; blocks: LedgerBlock[] }> {
  return apiRequest<{ integrity: LedgerIntegrity; blocks: LedgerBlock[] }>('/api/ledger');
}

export async function downloadShiftCutCsv(): Promise<{ blob: Blob; filename: string }> {
  const res = await fetch(`${API_BASE}/api/reports/shift-cut?format=csv`);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  const blob = await res.blob();
  const disp = res.headers.get('content-disposition') || '';
  const match = disp.match(/filename="?([^"]+)"?/i);
  const filename = match ? match[1] : `sellomx_corte_cep_${new Date().toISOString().slice(0, 10)}.csv`;
  return { blob, filename };
}

interface RawIntentRow {
  intent_id: string;
  session_id: string;
  channel: string;
  codi_qr_id: string;
  qr_payload: string;
  num_ref: string;
  amount_mxn: number;
  concept: string;
  hkdf_key_fingerprint: string;
  commitment_mac?: string;
  expires_at: number;
  status: string;
  settled_tx_id?: string | null;
  duplicate_attempts?: number;
  created_at?: number;
}

export async function fetchIntents(): Promise<IntentItem[]> {
  const rows = await apiRequest<RawIntentRow[]>('/api/intents');
  return rows.map((r) => ({
    intentId: r.intent_id,
    sessionId: r.session_id,
    channel: r.channel,
    codiQrId: r.codi_qr_id,
    qrPayload: r.qr_payload,
    numRef: r.num_ref,
    amountMxn: r.amount_mxn,
    concept: r.concept,
    hkdfKeyFingerprint: r.hkdf_key_fingerprint,
    commitmentMac: r.commitment_mac,
    expiresAt: r.expires_at,
    status: r.status,
    settledTxId: r.settled_tx_id ?? null,
    duplicateAttempts: r.duplicate_attempts ?? 0,
    createdAt: r.created_at,
  }));
}

interface RawSessionRow {
  session_id: string;
  user_alias_hash: string;
  alias_label: string;
  sector_id?: string;
  has_guardian?: number;
  max_tx_amount_mxn: number;
  hourly_limit_mxn: number;
  status: string;
  created_at?: number;
  revoked_at?: number | null;
}

export async function fetchSessionById(sessionId: string): Promise<SessionState> {
  const raw = await apiRequest<RawSessionRow>(`/api/sessions/${encodeURIComponent(sessionId)}`);
  return {
    sessionId: raw.session_id,
    userAliasHash: raw.user_alias_hash,
    aliasLabel: raw.alias_label,
    sectorId: raw.sector_id,
    hasGuardian: Boolean(raw.has_guardian),
    maxTxAmountMxn: raw.max_tx_amount_mxn,
    hourlyLimitMxn: raw.hourly_limit_mxn,
    status: raw.status,
    createdAt: raw.created_at,
    revokedAt: raw.revoked_at,
  };
}

export function pairFieldTerminal(params: {
  sessionId: string;
  terminalLabel: string;
  timestamp: number;
  nonce: string;
  signatureBase64: string;
}): Promise<PairedTerminalData> {
  return apiRequest<PairedTerminalData>(`/api/sessions/${encodeURIComponent(params.sessionId)}/pair-terminal`, {
    method: 'POST',
    body: JSON.stringify({
      terminalLabel: params.terminalLabel,
      timestamp: params.timestamp,
      nonce: params.nonce,
      signatureBase64: params.signatureBase64,
    }),
  });
}

export function registerGuardian(params: {
  sessionId: string;
  guardianPubKeyJwk: JsonWebKey;
  timestamp: number;
  nonce: string;
  signatureBase64: string;
}): Promise<{ ok: boolean; sessionId: string; hasGuardian: boolean }> {
  return apiRequest(`/api/sessions/${encodeURIComponent(params.sessionId)}/guardian`, {
    method: 'POST',
    body: JSON.stringify({
      guardianPubKeyJwk: params.guardianPubKeyJwk,
      timestamp: params.timestamp,
      nonce: params.nonce,
      signatureBase64: params.signatureBase64,
    }),
  });
}

export function startClabeRecoveryChallenge(params: {
  sessionId: string;
  ownerAlias: string;
}): Promise<RecoveryChallenge> {
  return apiRequest<RecoveryChallenge>('/api/recovery/clabe-challenge', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function fetchDuplicateIncidents(): Promise<DuplicateIncident[]> {
  const res = await apiRequest<{ incidents: DuplicateIncident[] }>('/api/incidents/duplicates');
  return res.incidents;
}

export function resolveDuplicateIncident(incidentId: string, merchantNote?: string): Promise<DuplicateIncident> {
  return apiRequest<DuplicateIncident>(`/api/incidents/duplicates/${encodeURIComponent(incidentId)}/resolve`, {
    method: 'POST',
    body: JSON.stringify({ merchantNote }),
  });
}

export function simulateLocalWebhook(params: {
  intent: IntentItem;
  kind: 'SETTLED' | 'DUPLICATE';
}): Promise<{ ok: boolean; ledgerStatus: string; deliveryAuthorized: boolean }> {
  const randomSuffix = Math.random().toString(36).slice(2, 10).toUpperCase();
  const txId = `01SIMTX${Date.now()}${randomSuffix}`;
  const trackingKey = `BANXICO-CEP-${String(Math.floor(100000 + Math.random() * 899999))}`;
  const eventType = params.intent.channel === 'PUSH' ? 'codi.pn.payment_received' : 'codi.qr.payment_received';

  return apiRequest('/api/webhooks/pey', {
    method: 'POST',
    body: JSON.stringify({
      type: eventType,
      transactionId: txId,
      codiQrId: params.intent.codiQrId,
      numRef: params.intent.numRef,
      amount: params.intent.amountMxn,
      datePaid: Math.floor(Date.now() / 1000),
      metadata: {
        trackingKey,
        externalMetadata: {
          ephemeralIntentId: params.intent.intentId,
          simulationKind: params.kind,
        },
      },
    }),
  });
}

export function simulateLocalRecoveryWebhook(challenge: RecoveryChallenge): Promise<unknown> {
  const txId = `01SIMREC${Date.now()}`;
  const trackingKey = `BANXICO-CEP-REC-${String(Math.floor(100000 + Math.random() * 899999))}`;
  return apiRequest('/api/webhooks/pey', {
    method: 'POST',
    body: JSON.stringify({
      type: 'codi.qr.payment_received',
      transactionId: txId,
      codiQrId: challenge.codiQrId,
      numRef: challenge.numRef,
      amount: challenge.expectedAmountMxn,
      datePaid: Math.floor(Date.now() / 1000),
      metadata: {
        trackingKey,
        externalMetadata: {
          recoveryChallengeId: challenge.challengeId,
          nonceConcept: challenge.nonceConcept,
        },
      },
    }),
  });
}
