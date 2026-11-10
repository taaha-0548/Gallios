import { randomBytes } from 'node:crypto';

export type GeneratedCredentials = { clientId: string; clientSecret: string };

/** A new client ID (public, recognisable prefix) and a high-entropy secret (shown once, stored only as a hash). */
export function generateCredentials(): GeneratedCredentials {
  return {
    clientId: `gal_${randomBytes(12).toString('hex')}`,
    clientSecret: `gals_${randomBytes(32).toString('base64url')}`,
  };
}
