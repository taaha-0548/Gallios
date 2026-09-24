export const DEFAULT_PENDING_TTL_SECONDS = 172800;
export const DEFAULT_RECEIPT_TTL_SECONDS = 1800;
export const MIN_RECEIPT_TTL_SECONDS = 900;
export const MAX_RECEIPT_TTL_SECONDS = 3600;

export const DEFAULT_RECEIPT_SECRET = 'change-me-consent-receipt-local-only';
export const DEFAULT_CALLBACK_SECRET = 'change-me-consent-callback-local-only';

export function resolvePendingTtlSeconds(): number {
  const raw = Number(process.env.CONSENT_PENDING_TTL_SECONDS ?? DEFAULT_PENDING_TTL_SECONDS);
  return Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_PENDING_TTL_SECONDS;
}

export function resolveReceiptTtlSeconds(): number {
  const raw = Number(process.env.CONSENT_RECEIPT_TTL_SECONDS ?? DEFAULT_RECEIPT_TTL_SECONDS);
  if (!Number.isFinite(raw) || raw <= 0) return DEFAULT_RECEIPT_TTL_SECONDS;
  return Math.min(MAX_RECEIPT_TTL_SECONDS, Math.max(MIN_RECEIPT_TTL_SECONDS, raw));
}

export function resolveReceiptSecret(): string {
  return process.env.CONSENT_RECEIPT_SECRET?.trim() || DEFAULT_RECEIPT_SECRET;
}

export function resolveCallbackSecret(): string {
  return process.env.CONSENT_CALLBACK_SECRET?.trim() || DEFAULT_CALLBACK_SECRET;
}
