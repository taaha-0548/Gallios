export const WELL_KNOWN_DEMO_CLIENT_ID = 'dev-partner';
export const WELL_KNOWN_DEMO_CLIENT_SECRET = 'dev-secret-change-me';

export type DemoFintech = { name: string; clientId: string; clientSecret: string };

/**
 * The demo fintech to seed, or null for none.
 *   DEMO_FINTECH_CLIENT_ID + DEMO_FINTECH_CLIENT_SECRET  used as given (set both on a hosted environment)
 *   otherwise the well-known dev credentials, but never when NODE_ENV=production, because they are public.
 * The well-known secret is also refused in production when config sets it.
 */
export function demoFintechToSeed(env: NodeJS.ProcessEnv): DemoFintech | null {
  const production = env.NODE_ENV === 'production';
  const clientId = env.DEMO_FINTECH_CLIENT_ID?.trim();
  const clientSecret = env.DEMO_FINTECH_CLIENT_SECRET;

  if (clientId && clientSecret) {
    if (production && clientSecret === WELL_KNOWN_DEMO_CLIENT_SECRET) {
      console.warn('[fintech-accounts] not seeding the demo fintech: DEMO_FINTECH_CLIENT_SECRET is the well-known dev secret');
      return null;
    }
    return { name: 'Demo fintech', clientId, clientSecret };
  }
  if (clientId || clientSecret) {
    console.warn('[fintech-accounts] not seeding the demo fintech: set both DEMO_FINTECH_CLIENT_ID and DEMO_FINTECH_CLIENT_SECRET');
    return null;
  }
  if (production) {
    console.log('[fintech-accounts] no demo fintech seeded: DEMO_FINTECH_CLIENT_ID/SECRET are not set, and the dev credentials are not seeded in production');
    return null;
  }
  return { name: 'Demo fintech', clientId: WELL_KNOWN_DEMO_CLIENT_ID, clientSecret: WELL_KNOWN_DEMO_CLIENT_SECRET };
}
