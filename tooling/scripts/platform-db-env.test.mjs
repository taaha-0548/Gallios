// node --test tooling/scripts/platform-db-env.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { platformDbEnv } from './platform-db-env.mjs';

// The root .env's DB_* settings: the provider Postgres, never platform-core's database.
const providerDb = { DB_HOST: 'localhost', DB_PORT: '5434', DB_USER: 'gallio', DB_PASSWORD: 'gallio' };

// The platform Postgres that docker-compose.yml publishes on the host.
const platformPostgres = {
  DB_HOST: 'localhost',
  DB_PORT: '5433',
  DB_USER: 'platform',
  DB_PASSWORD: 'platform-secret',
  DB_NAME: 'platform_core_db',
};

test('platform-core gets the database the PLATFORM_DB_* settings name, not the provider one', () => {
  const dbEnv = platformDbEnv({
    ...providerDb,
    PLATFORM_DB_HOST: 'db.internal',
    PLATFORM_DB_PORT: '6543',
    PLATFORM_DB_USER: 'alice',
    PLATFORM_DB_PASSWORD: 'alice-secret',
    PLATFORM_DB_NAME: 'pnpm_dev_platform_db',
  });

  assert.deepEqual(dbEnv, {
    DB_HOST: 'db.internal',
    DB_PORT: '6543',
    DB_USER: 'alice',
    DB_PASSWORD: 'alice-secret',
    DB_NAME: 'pnpm_dev_platform_db',
  });
});

test('without PLATFORM_DB_* settings, platform-core gets the platform Postgres on port 5433', () => {
  assert.deepEqual(platformDbEnv(providerDb), platformPostgres);
});

test('a blank PLATFORM_DB_* setting counts as unset, as it does in docker-compose', () => {
  const dbEnv = platformDbEnv({
    ...providerDb,
    PLATFORM_DB_HOST: '',
    PLATFORM_DB_PORT: '',
    PLATFORM_DB_USER: '',
    PLATFORM_DB_PASSWORD: '',
    PLATFORM_DB_NAME: '',
  });

  assert.deepEqual(dbEnv, platformPostgres);
});
