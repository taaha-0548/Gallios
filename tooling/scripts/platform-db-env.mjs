/**
 * The DB_* settings platform-core reads, for running it on the host (pnpm dev). The root .env's DB_* belong to the
 * provider Postgres (5434); platform-core's own database is PLATFORM_DB_*, which docker-compose maps onto DB_* too.
 * The defaults are the platform Postgres that docker-compose.yml publishes on localhost:5433. Like compose's
 * ${VAR:-default}, a blank setting takes the default, so both sides agree on the credentials the container got.
 */
export function platformDbEnv(env) {
  return {
    DB_HOST: env.PLATFORM_DB_HOST || 'localhost',
    DB_PORT: env.PLATFORM_DB_PORT || '5433',
    DB_USER: env.PLATFORM_DB_USER || 'platform',
    DB_PASSWORD: env.PLATFORM_DB_PASSWORD || 'platform-secret',
    DB_NAME: env.PLATFORM_DB_NAME || 'platform_core_db',
  };
}
