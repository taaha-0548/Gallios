#!/usr/bin/env node
/**
 * Create all 28 Gallios provider DBs on the running provider Postgres container.
 * Safe to re-run (idempotent). Use when Postgres volume predates init-databases.sh.
 */
import { spawnSync } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');
const composeFile = path.join(root, 'infra/docker/docker-compose.providers.yml');
const container =
  process.env.PROVIDER_POSTGRES_CONTAINER ?? 'gallio-providers-postgres-1';

function run(args) {
  const result = spawnSync('docker', args, {
    encoding: 'utf8',
    shell: process.platform === 'win32',
    stdio: 'inherit',
  });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

const inspect = spawnSync(
  'docker',
  ['inspect', '-f', '{{.State.Running}}', container],
  { encoding: 'utf8', shell: process.platform === 'win32' },
);
if (inspect.stdout?.trim() !== 'true') {
  console.error(
    `Postgres container "${container}" is not running. Start providers compose first:\n` +
      `  docker compose -f infra/docker/docker-compose.providers.yml up -d postgres`,
  );
  process.exit(1);
}

console.log(`Ensuring 28 provider databases in ${container}…`);
run([
  'exec',
  container,
  'sh',
  '/docker-entrypoint-initdb.d/01-init-databases.sh',
]);

console.log('Done. Restart provider containers:');
console.log(
  '  docker compose -f infra/docker/docker-compose.providers.yml --profile all up -d',
);
