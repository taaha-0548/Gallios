import { createHmac, timingSafeEqual } from 'crypto';

export type ConsentDenialReason =
  | 'consent_missing'
  | 'expired'
  | 'revoked'
  | 'denied';

export class ReceiptVerifyError extends Error {
  constructor(public readonly reason: 'consent_missing' | 'expired') {
    super(reason);
    this.name = 'ReceiptVerifyError';
  }
}

export interface ReceiptClaims {
  jti: string;
  consentId: string;
  customerId: string;
  institutionId: string;
  domain: string;
  exp: number;
  iat?: number;
}

export function verifyReceiptJwt(token: string, secret: string): ReceiptClaims {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new ReceiptVerifyError('consent_missing');
  }
  const [header, payload, signature] = parts;
  const expected = createHmac('sha256', secret)
    .update(`${header}.${payload}`)
    .digest();
  let actual: Buffer;
  try {
    actual = Buffer.from(signature, 'base64url');
  } catch {
    throw new ReceiptVerifyError('consent_missing');
  }
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    throw new ReceiptVerifyError('consent_missing');
  }
  let claims: ReceiptClaims;
  try {
    claims = JSON.parse(
      Buffer.from(payload, 'base64url').toString('utf8'),
    ) as ReceiptClaims;
  } catch {
    throw new ReceiptVerifyError('consent_missing');
  }
  if (typeof claims.exp !== 'number' || claims.exp * 1000 <= Date.now()) {
    throw new ReceiptVerifyError('expired');
  }
  if (
    typeof claims.consentId !== 'string' ||
    typeof claims.institutionId !== 'string'
  ) {
    throw new ReceiptVerifyError('consent_missing');
  }
  return claims;
}

export function resolveReceiptSecret(): string {
  return (
    process.env.CONSENT_RECEIPT_SECRET?.trim() ||
    'change-me-consent-receipt-local-only'
  );
}
