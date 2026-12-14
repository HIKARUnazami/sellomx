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

/**
 * Ensures intent concept matches backend createIntentSchema (min 2, max 40 chars).
 */
export function buildCompactConcept(raw: string, fallback = 'Cobro CoDi'): string {
  const cleaned = raw.replace(/\s+/g, ' ').trim();
  const base = cleaned.length >= 2 ? cleaned : fallback;
  if (base.length <= 40) return base;
  return `${base.slice(0, 39).trimEnd()}…`;
}
