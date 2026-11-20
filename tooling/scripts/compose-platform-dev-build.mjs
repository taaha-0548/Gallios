#!/usr/bin/env node
/**
 * Build platform dev images one at a time (avoids parallel npm/registry timeouts).
 */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const compose = (args) => {
  const r = spawnSync(
    'docker',
    [
      'compose',
      '-f',
      join(root, 'infra/docker/docker-compose.yml'),
      '-f',
      join(root, 'infra/docker/docker-compose.dev.yml'),
      ...args,
    ],
    { stdio: 'inherit', cwd: root, shell: process.platform === 'win32' },
  );
  if (r.status !== 0) process.exit(r.status ?? 1);
};

for (const service of ['connector-stubs', 'pipeline-crew', 'platform-core']) {
  console.log(`\n[compose-platform-dev-build] building ${service}...\n`);
  compose(['build', service]);
}
