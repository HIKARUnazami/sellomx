import crypto from 'node:crypto';
import { config } from './config';
import { timingSafeEqualBase64 } from './crypto';

export interface PeyQrRequest {
  amount: number;
  concept: string;
  expiration: number;
  numRef: string;
  generateImage?: boolean;
  bankAccountId?: string;
  metadata?: Record<string, string>;
}

export interface PeyQrResponse {
  codiQrId: string;
  qrPayload: string;
  raw: Record<string, unknown>;
  simulated: boolean;
}

export interface PeyPushRequest {
  phoneNumber: string;
  amount: number;
  concept: string;
  expiration: number;
  numRef: string;
  bankAccountId?: string;
  metadata?: Record<string, string>;
}

export interface PeyPushResponse {
  codiPushId: string;
  raw: Record<string, unknown>;
  simulated: boolean;
}

const PEY_MIN_EXPIRATION_SECONDS = 360;

function normalizePeyExpiration(seconds: number): number {
  if (seconds === 0) return 0;
  return Math.max(PEY_MIN_EXPIRATION_SECONDS, Math.round(seconds));
}

export async function createPeyQr(req: PeyQrRequest): Promise<PeyQrResponse> {
  if (!config.peyApiKey || config.peyApiKey.startsWith('reemplaza_')) {
    if (!config.allowLocalSimulation) {
      throw new Error(
        'PEY_API_KEY no configurada. Configura tu llave real de pey.build en .env (o ALLOW_LOCAL_SIMULATION=true solo para pruebas locales).'
      );
    }
    const mockId = `SIMQR-${req.numRef}`;
    return {
      codiQrId: mockId,
      qrPayload: JSON.stringify({
        TYP: '19',
        V: { DEV: 'SelloMX/Sim' },
        ic: { IDC: mockId, SER: 1, ENC: 'SIMULATED_LOCAL_ONLY' },
        cry: 'MXN',
        amo: req.amount,
        des: req.concept,
      }),
      raw: { id: mockId, simulated: true },
      simulated: true,
    };
  }

  const body: Record<string, unknown> = {
    amount: req.amount,
    concept: req.concept,
    expiration: normalizePeyExpiration(req.expiration),
    numRef: req.numRef,
    generateImage: req.generateImage ?? false,
    metadata: req.metadata || {},
  };
  if (req.bankAccountId || config.peyBankAccountId) {
    body.bankAccountId = req.bankAccountId || config.peyBankAccountId;
  }

  const res = await fetch(`${config.peyBaseUrl}/codi/qr`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.peyApiKey}`,
      'Content-Type': 'application/json',
      'User-Agent': 'SelloMX-Hackaton2026/2.0',
    },
    body: JSON.stringify(body),
  });

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new Error(`Error Pey POST /codi/qr (${res.status}): ${JSON.stringify(data)}`);
  }

  const codiQrId = String(
    data.codiQrId || data.id || data.idc || (data.data as Record<string, unknown>)?.codiQrId || req.numRef
  );
  const qrPayload = String(
    data.qr ||
      data.qrCode ||
      data.qrString ||
      data.cadena ||
      (data.data as Record<string, unknown>)?.qr ||
      JSON.stringify(data)
  );

  return { codiQrId, qrPayload, raw: data, simulated: false };
}

export async function createPeyPush(req: PeyPushRequest): Promise<PeyPushResponse> {
  if (!config.peyApiKey || config.peyApiKey.startsWith('reemplaza_')) {
    if (!config.allowLocalSimulation) {
      throw new Error(
        'PEY_API_KEY no configurada. Configura tu llave real de pey.build en .env (o ALLOW_LOCAL_SIMULATION=true solo para pruebas locales).'
      );
    }
    const mockId = `SIMPN-${req.numRef}`;
    return {
      codiPushId: mockId,
      raw: { id: mockId, phoneNumber: req.phoneNumber, simulated: true },
      simulated: true,
    };
  }

  const body: Record<string, unknown> = {
    phoneNumber: req.phoneNumber,
    amount: req.amount,
    concept: req.concept,
    expiration: normalizePeyExpiration(req.expiration),
    numRef: req.numRef,
    metadata: req.metadata || {},
  };
  if (req.bankAccountId || config.peyBankAccountId) {
    body.bankAccountId = req.bankAccountId || config.peyBankAccountId;
  }

  const res = await fetch(`${config.peyBaseUrl}/codi/pn`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.peyApiKey}`,
      'Content-Type': 'application/json',
      'User-Agent': 'SelloMX-Hackaton2026/2.0',
    },
    body: JSON.stringify(body),
  });

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new Error(`Error Pey POST /codi/pn (${res.status}): ${JSON.stringify(data)}`);
  }

  const codiPushId = String(data.id || data.transactionId || req.numRef);
  return { codiPushId, raw: data, simulated: false };
}

function decodeWebhookSecret(secret: string): Buffer {
  const cleaned = secret.startsWith('whsec_') ? secret.slice('whsec_'.length) : secret;
  return Buffer.from(cleaned, 'base64');
}

/**
 * Verificación Standard Webhooks (HMAC-SHA256 en tiempo constante con timingSafeEqual y ventana ±300 s).
 */
export function verifyPeyWebhook(
  rawBody: string,
  headers: Record<string, string | string[] | undefined>
): { event: Record<string, unknown>; webhookId: string | null } {
  const flatHeaders: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers)) {
    if (typeof v === 'string') flatHeaders[k.toLowerCase()] = v;
  }

  const webhookId = flatHeaders['webhook-id'] || null;

  if (config.peyWebhookSecret && !config.peyWebhookSecret.includes('reemplaza_')) {
    const msgId = flatHeaders['webhook-id'];
    const msgTimestamp = flatHeaders['webhook-timestamp'];
    const msgSignature = flatHeaders['webhook-signature'];

    if (!msgId || !msgTimestamp || !msgSignature) {
      throw new Error('Encabezados Standard Webhooks incompletos.');
    }

    const tsNum = Number(msgTimestamp);
    const nowSec = Math.floor(Date.now() / 1000);
    if (!Number.isFinite(tsNum) || Math.abs(nowSec - tsNum) > 300) {
      throw new Error('Timestamp de webhook fuera de ventana permitida (±300 s).');
    }

    const secretKey = decodeWebhookSecret(config.peyWebhookSecret);
    const signedContent = `${msgId}.${msgTimestamp}.${rawBody}`;
    const expectedSigBase64 = crypto.createHmac('sha256', secretKey).update(signedContent, 'utf8').digest('base64');

    const candidates = msgSignature
      .split(/\s+/)
      .map((part) => part.trim())
      .filter(Boolean);

    let matched = false;
    for (const candidate of candidates) {
      const [version, sigValue] = candidate.split(',');
      if (version === 'v1' && sigValue && timingSafeEqualBase64(sigValue, expectedSigBase64)) {
        matched = true;
        break;
      }
    }

    if (!matched) {
      throw new Error('Firma HMAC-SHA256 de Standard Webhooks inválida.');
    }

    return { event: JSON.parse(rawBody) as Record<string, unknown>, webhookId: msgId };
  }

  if (!config.allowLocalSimulation) {
    throw new Error('PEY_WEBHOOK_SECRET no configurado para verificar Standard Webhooks.');
  }

  return { event: JSON.parse(rawBody) as Record<string, unknown>, webhookId };
}
