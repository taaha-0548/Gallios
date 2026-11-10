#!/usr/bin/env node
/**
 * Hybrid dev: Redis + connector-stubs + ai-core + the platform Postgres (:5433) in Docker, platform-core on host
 * (nest --watch). Gallios providers and their Postgres: start separately (pnpm providers:up:lite).
 *
 *   pnpm dev
 *   DEV_CONNECTOR_WATCH=1 pnpm dev   # connector also hot-reloads (dev Dockerfile)
 */
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { readFileSync, existsSync } from 'node:fs';
import { platformDbEnv } from './platform-db-env.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');

function loadEnvFile(filePath) {
  if (!existsSync(filePath)) return;
  const content = readFileSync(filePath, 'utf8');
  for (const line of content.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const val = trimmed.slice(eqIdx + 1).trim();
    if (key && process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

loadEnvFile(join(root, '.env'));
loadEnvFile(join(root, '.env.local'));

const shell = process.platform === 'win32';
const depsOnly = process.argv.includes('--deps-only');
const skipDocker = process.env.SKIP_DOCKER_DEPS === '1';

function dockerPreflight() {
  const info = spawnSync('docker', ['info'], { encoding: 'utf8', shell });
  if (info.status === 0) return;
  const err = `${info.stderr ?? ''}${info.stdout ?? ''}`;
  console.error(`
[dev] Docker Desktop engine is not healthy (cannot run "docker info").

This is not a Gallios bug — the Linux engine behind Docker Desktop is stopped or stuck
(common after quitting Docker to cool the laptop).

Fix:
  1. Start Docker Desktop and wait until it shows "Engine running"
  2. Confirm: docker info
  3. Retry: pnpm dev

If it still fails: Quit Docker Desktop → wsl --shutdown → start Docker Desktop again.

Platform-only (no Redis/connector/Postgres in Docker — scoring will not work end-to-end):
  $env:SKIP_DOCKER_DEPS=1; pnpm dev
`);
  if (err.includes('500 Internal Server Error')) {
    console.error('[dev] (engine returned HTTP 500 on the Docker API)\n');
  }
  process.exit(1);
}

function ensureProvidersNetwork() {
  const inspect = spawnSync('docker', ['network', 'inspect', 'gallio-providers'], {
    stdio: 'ignore',
    shell,
  });
  if (inspect.status === 0) return;
  console.log('[dev] creating docker network gallio-providers (providers compose uses this too)');
  run('docker', ['network', 'create', 'gallio-providers']);
}

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, {
    stdio: 'inherit',
    cwd: root,
    shell,
    ...opts,
  });
  if (r.status !== 0 && !opts.allowFail) {
    process.exit(r.status ?? 1);
  }
  return r;
}

function warnIfNoProviders() {
  const ps = spawnSync(
    'docker',
    ['ps', '--filter', 'name=gallio-providers', '--format', '{{.Names}}'],
    { encoding: 'utf8', shell },
  );
  const lines = (ps.stdout ?? '').trim().split('\n').filter(Boolean);
  if (lines.length === 0) {
    console.warn(
      '\n[dev] No gallio-providers containers running. Scoring export will fail until you run:\n' +
        '      pnpm providers:up:lite\n',
    );
  }
}

if (!skipDocker) {
  dockerPreflight();
  ensureProvidersNetwork();
  spawnSync('docker', ['stop', 'gallio-platform-core'], { stdio: 'ignore', shell });

  const compose = [
    'compose',
    '-f',
    join(root, 'infra/docker/docker-compose.yml'),
  ];
  if (process.env.DEV_CONNECTOR_WATCH === '1') {
    compose.push('-f', join(root, 'infra/docker/docker-compose.dev.yml'));
  }

  const upArgs = [...compose, 'up', '-d', 'redis', 'connector-stubs', 'ai-core', 'postgres'];
  if (process.env.DEV_CONNECTOR_WATCH === '1') {
    upArgs.push('--build');
  }

  console.log('[dev] starting redis + connector-stubs + ai-core + platform Postgres in Docker…');
  run('docker', upArgs);

  warnIfNoProviders();
} else {
  console.warn(
    '[dev] SKIP_DOCKER_DEPS=1 — not starting Redis/connector/Postgres. Use only for Swagger/platform work.\n',
  );
}

if (depsOnly) {
  console.log('[dev] deps ready — platform not started (--deps-only)');
  process.exit(0);
}

const env = {
  ...process.env,
  CONNECTOR_STUB_BASE_URL: process.env.CONNECTOR_STUB_BASE_URL ?? 'http://localhost:8080',
  REDIS_URL: process.env.REDIS_URL ?? 'redis://localhost:6379',
  AI_CORE_STUB_MODE: process.env.AI_CORE_STUB_MODE ?? 'live',
  AI_CORE_URL: process.env.AI_CORE_URL ?? 'http://localhost:8000',
  ENABLE_DEBUG_ROUTES: process.env.ENABLE_DEBUG_ROUTES ?? 'true',
  JWT_SECRET: process.env.JWT_SECRET ?? 'change-me-local-only',
  AUTH_CLIENT_ID: process.env.AUTH_CLIENT_ID ?? 'dev-partner',
  AUTH_CLIENT_SECRET: process.env.AUTH_CLIENT_SECRET ?? 'dev-secret-change-me',
  REDIS_UNAVAILABLE_BEHAVIOR: process.env.REDIS_UNAVAILABLE_BEHAVIOR ?? 'bypass',
  PORT: process.env.PORT ?? '3000',
  // After ...process.env, so the root .env's DB_* (the provider Postgres) never reach platform-core.
  ...platformDbEnv(process.env),
};

console.log('[dev] starting platform-core on host :3000 (nest --watch)…\n');
const child = spawn('pnpm', ['--filter', '@gallio/platform-core', 'start:dev'], {
  stdio: 'inherit',
  cwd: root,
  shell,
  env,
});

child.on('exit', (code) => process.exit(code ?? 0));
