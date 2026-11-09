process.env.JWT_SECRET ??= 'change-me-local-only';
process.env.CONSENT_RECEIPT_SECRET ??= 'change-me-consent-receipt-local-only';
process.env.CONSENT_CALLBACK_SECRET ??= 'change-me-consent-callback-local-only';
process.env.INSTITUTION_REGISTRY_PATH ??=
  require('path').resolve(__dirname, '../../../infra/docker/institution-registry.json');
