import type { INestApplication } from '@nestjs/common';

/** Browsers may call the API only from the sites on this comma-separated list. Empty or unset means no site. */
export function configureCors(app: INestApplication, allowedOrigins = process.env.CORS_ALLOWED_ORIGINS): void {
  const origins = (allowedOrigins ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  app.enableCors({ origin: origins, credentials: true });
}
