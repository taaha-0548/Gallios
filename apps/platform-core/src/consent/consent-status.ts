export const CONSENT_STATUSES = [
  'pending',
  'granted',
  'denied',
  'expired',
  'revoked',
] as const;

export type ConsentStatus = (typeof CONSENT_STATUSES)[number];

/** First GrantEvent method. Others may be added later — do not assume this is the only one. */
export const GRANT_METHOD_STUB_BANK_OTP = 'stub_bank_otp';
