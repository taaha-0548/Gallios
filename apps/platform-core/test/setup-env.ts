import { resolve } from 'node:path';

process.env.JWT_SECRET ??= 'change-me-local-only';
process.env.AUTH_CLIENT_ID ??= 'dev-partner';
process.env.AUTH_CLIENT_SECRET ??= 'dev-secret-change-me';
process.env.CONSENT_RECEIPT_SECRET ??= 'change-me-consent-receipt-local-only';
process.env.CONSENT_CALLBACK_SECRET ??= 'change-me-consent-callback-local-only';
process.env.INSTITUTION_REGISTRY_PATH ??=
  resolve(__dirname, '../../../infra/docker/institution-registry.json');
process.env.AI_CORE_STUB_MODE ??= 'golden';
