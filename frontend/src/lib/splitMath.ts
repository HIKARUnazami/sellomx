export function mxnToCents(amountMxn: number): number {
  if (!Number.isFinite(amountMxn) || amountMxn < 0) {
    throw new Error('INVALID_AMOUNT_MXN');
  }
  return Math.round(amountMxn * 100);
}

export function centsToMxn(cents: number): number {
  if (!Number.isFinite(cents) || !Number.isInteger(cents) || cents < 0) {
    throw new Error('INVALID_CENTS');
  }
  return Number((cents / 100).toFixed(2));
}

export function calculateTipAndTotalCents(
  subtotalMxn: number,
  tipPercent: number
): { subtotalCents: number; tipCents: number; totalCents: number; totalMxn: number } {
  if (!Number.isFinite(tipPercent) || tipPercent < 0 || tipPercent > 100) {
    throw new Error('INVALID_TIP_PERCENT');
  }
  const subtotalCents = mxnToCents(subtotalMxn);
  const tipCents = Math.round((subtotalCents * tipPercent) / 100);
  const totalCents = subtotalCents + tipCents;
  return {
    subtotalCents,
    tipCents,
    totalCents,
    totalMxn: centsToMxn(totalCents),
  };
}

export function splitAmountEquallyCents(totalCents: number, parts: number): number[] {
  if (!Number.isInteger(totalCents) || totalCents <= 0) {
    throw new Error('INVALID_TOTAL_CENTS');
  }
  if (!Number.isInteger(parts) || parts < 1 || parts > 50) {
    throw new Error('INVALID_SPLIT_PARTS');
  }
  const base = Math.floor(totalCents / parts);
  const remainder = totalCents % parts;
  return Array.from({ length: parts }, (_, idx) => base + (idx < remainder ? 1 : 0));
}

export interface DeferredPaymentCentsResult {
  payerConsumptionCents: number;
  tipCents: number;
  payerTotalCents: number;
  newRemainingCents: number;
  isTableSettled: boolean;
}

export function applyDeferredPaymentCents(
  tableTotalCents: number,
  alreadyAllocatedCents: number,
  payerConsumptionCents: number,
  tipPct: number
): DeferredPaymentCentsResult {
  if (!Number.isInteger(tableTotalCents) || tableTotalCents <= 0) {
    throw new Error('INVALID_TABLE_TOTAL_CENTS');
  }
  if (
    !Number.isInteger(alreadyAllocatedCents) ||
    alreadyAllocatedCents < 0 ||
    alreadyAllocatedCents > tableTotalCents
  ) {
    throw new Error('INVALID_ALREADY_ALLOCATED_CENTS');
  }
  if (!Number.isInteger(payerConsumptionCents) || payerConsumptionCents <= 0) {
    throw new Error('INVALID_PAYER_CONSUMPTION_CENTS');
  }
  if (!Number.isFinite(tipPct) || tipPct < 0 || tipPct > 100) {
    throw new Error('INVALID_TIP_PERCENT');
  }

  const remainingCents = tableTotalCents - alreadyAllocatedCents;
  if (payerConsumptionCents > remainingCents) {
    throw new Error('PAYER_EXCEEDS_REMAINING_TABLE_CENTS');
  }

  const tipCents = Math.round((payerConsumptionCents * tipPct) / 100);
  const payerTotalCents = payerConsumptionCents + tipCents;
  const newRemainingCents = remainingCents - payerConsumptionCents;

  return {
    payerConsumptionCents,
    tipCents,
    payerTotalCents,
    newRemainingCents,
    isTableSettled: newRemainingCents === 0,
  };
}

export interface CodiGroupedChainResult {
  chunksCents: number[];
  totalChunks: number;
  sumCents: number;
  requiresGrouping: boolean;
}

export function buildCodiGroupedChainCents(
  totalCents: number,
  maxPerTxCents = 800000,
  maxChunks = 5
): CodiGroupedChainResult {
  if (!Number.isInteger(totalCents) || totalCents <= 0) {
    throw new Error('INVALID_TOTAL_CENTS');
  }
  if (!Number.isInteger(maxPerTxCents) || maxPerTxCents <= 0) {
    throw new Error('INVALID_MAX_PER_TX_CENTS');
  }
  if (!Number.isInteger(maxChunks) || maxChunks < 1) {
    throw new Error('INVALID_MAX_CHUNKS');
  }
  if (totalCents > maxPerTxCents * maxChunks) {
    throw new Error('EXCEEDS_MAX_GROUPED_CHAIN_CENTS');
  }

  const chunksCents: number[] = [];
  let left = totalCents;
  while (left > 0) {
    const chunk = Math.min(left, maxPerTxCents);
    chunksCents.push(chunk);
    left -= chunk;
  }

  return {
    chunksCents,
    totalChunks: chunksCents.length,
    sumCents: totalCents,
    requiresGrouping: chunksCents.length > 1,
  };
}

/**
 * Ensures intent concept matches backend createIntentSchema (min 2, max 40 chars).
 */
export function buildCompactConcept(raw: string, fallback = 'Cobro CoDi'): string {
  const cleaned = raw.replace(/\s+/g, ' ').trim();
  const base = cleaned.length >= 2 ? cleaned : fallback;
  if (base.length <= 40) return base;
  return `${base.slice(0, 39).trimEnd()}…`;
}

export function generateCodiGroupId(): string {
  const code = Math.floor(1000 + Math.random() * 9000);
  return `GRP-${code}`;
}

export function parseCodiGroupTag(
  concept: string
): { groupId: string; partIndex?: number; totalParts?: number } | null {
  const match = concept.match(/\[(GRP-\d{4})\]/);
  if (!match) return null;
  const partMatch = concept.match(/(\d+)\/(\d+)/);
  return {
    groupId: match[1],
    partIndex: partMatch ? Number(partMatch[1]) : undefined,
    totalParts: partMatch ? Number(partMatch[2]) : undefined,
  };
}

/**
 * Builds <= 40 char concept preserving `[GRP-XXXX]` prefix and `Exh i/n` suffix.
 */
export function buildGroupedExhibitionConcept(
  groupId: string,
  label: string,
  partIndex: number,
  totalParts: number
): string {
  const prefix = `[${groupId}] `;
  const suffix = ` · Exh ${partIndex}/${totalParts}`;
  const budget = Math.max(4, 40 - prefix.length - suffix.length);
  const cleanLabel = (label.replace(/\s+/g, ' ').trim() || 'Cuenta').slice(0, budget).trimEnd();
  return `${prefix}${cleanLabel}${suffix}`;
}
