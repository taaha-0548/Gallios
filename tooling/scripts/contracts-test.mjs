#!/usr/bin/env node
// Run the AuditLedger Foundry tests in Docker (no local Foundry install needed).
//   node tooling/scripts/contracts-test.mjs [extra forge args]   e.g. --gas-report, -vvv
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const contracts = join(dirname(fileURLToPath(import.meta.url)), '../../contracts');
const args = process.argv.slice(2);
const r = spawnSync(
  'docker',
  ['run', '--rm', '-v', `${contracts}:/c`, '-w', '/c', '--entrypoint', 'forge', 'ghcr.io/foundry-rs/foundry:v1.5.1', 'test', ...(args.length ? args : ['--gas-report'])],
  { stdio: 'inherit', env: { ...process.env, MSYS_NO_PATHCONV: '1' } },
);
process.exit(r.status ?? 1);
