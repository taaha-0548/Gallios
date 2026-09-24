#!/usr/bin/env node
/**
 * Build provider compose images with a sane parallel limit (avoids 28× pnpm install on Windows).
 * Usage: node tooling/scripts/compose-providers-build.mjs [profile]
 *   profile defaults to "all" (use "scoring" for lite stack).
 */
import { spawnSync } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

const profile = process.argv[2] ?? 'all';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');
const composeFile = path.join(root, 'infra/docker/docker-compose.providers.yml');

const env = {
  ...process.env,
  COMPOSE_PARALLEL_LIMIT: process.env.COMPOSE_PARALLEL_LIMIT ?? '4',
};

const result = spawnSync(
  'docker',
  ['compose', '-f', composeFile, '--profile', profile, 'build'],
  { cwd: root, env, stdio: 'inherit', shell: process.platform === 'win32' },
);

process.exit(result.status ?? 1);
