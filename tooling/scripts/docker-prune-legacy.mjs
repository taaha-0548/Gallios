#!/usr/bin/env node
/**
 * Remove stopped legacy Gallios containers and unused Docker images from the old
 * data-holder stack and from duplicate per-provider image builds.
 *
 * Safe to run while the new stack is stopped. Does not remove postgres/redis data volumes.
 *
 * Usage: node tooling/scripts/docker-prune-legacy.mjs [--dangling]
 */
import { spawnSync } from 'child_process';

const withDangling = process.argv.includes('--dangling');

function run(cmd, args, { ignoreError = false } = {}) {
  const result = spawnSync(cmd, args, {
    encoding: 'utf8',
    shell: process.platform === 'win32',
  });
  const out = (result.stdout ?? '') + (result.stderr ?? '');
  if (result.status !== 0 && !ignoreError) {
    console.error(out);
    return null;
  }
  return out;
}

function lines(text) {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
}

const KEEP_IMAGE_PREFIXES = [
  'gallio-providers/bank-service',
  'gallio-providers/bureau-service',
  'gallio-providers/wallet-service',
  'gallio-providers/utility-service',
  'gallio-providers/fbr-service',
  'gallio-providers/telco-service',
  'gallio-providers/investment-service',
  'gallio-providers/ecommerce-service',
  'gallio-connector-stubs',
  'gallio-platform-core',
  'gallio/connector-stubs',
  'gallio/platform-core',
  'postgres',
  'redis',
];

const LEGACY_IMAGE_PATTERNS = [
  /^gallio-providers-[a-z0-9]+-server/i,
  /^gallio-data-holder-api/i,
  /^data-holder-api/i,
  /^gallio-holder-/i,
  /^holder-/i,
  /stub-migrate/i,
  /^gallio-stub/i,
];

function shouldRemoveImage(ref) {
  const name = ref.split(':')[0];
  if (KEEP_IMAGE_PREFIXES.some((p) => name === p || name.startsWith(`${p}:`))) {
    return false;
  }
  if (KEEP_IMAGE_PREFIXES.some((p) => ref.startsWith(p))) {
    return false;
  }
  return LEGACY_IMAGE_PATTERNS.some((re) => re.test(ref));
}

console.log('Removing stopped legacy containers (holder / data-holder / stub-migrate)…');
run(
  'docker',
  [
    'ps',
    '-a',
    '--filter',
    'name=holder-',
    '--filter',
    'name=data-holder',
    '--filter',
    'name=stub-migrate',
    '--format',
    '{{.ID}}',
  ],
  { ignoreError: true },
);

for (const filter of ['name=holder-', 'name=data-holder', 'name=stub-migrate']) {
  const ids = run('docker', ['ps', '-aq', '--filter', filter], { ignoreError: true });
  if (ids) {
    const idList = lines(ids);
    if (idList.length) {
      run('docker', ['rm', '-f', ...idList], { ignoreError: true });
      console.log(`  removed ${idList.length} container(s) matching ${filter}`);
    }
  }
}

console.log('Scanning local images…');
const imagesOut = run('docker', ['images', '--format', '{{.Repository}}:{{.Tag}}']);
if (!imagesOut) {
  console.error('Could not list Docker images (is Docker running?)');
  process.exit(1);
}

const toRemove = lines(imagesOut).filter(
  (ref) => ref !== '<none>:<none>' && shouldRemoveImage(ref),
);

if (toRemove.length) {
  console.log(`Removing ${toRemove.length} legacy / duplicate image tag(s):`);
  for (const ref of toRemove) {
    console.log(`  - ${ref}`);
  }
  run('docker', ['rmi', '-f', ...toRemove], { ignoreError: true });
} else {
  console.log('No legacy provider or data-holder images found.');
}

if (withDangling) {
  console.log('Pruning dangling build layers…');
  run('docker', ['image', 'prune', '-f'], { ignoreError: true });
}

console.log('Done. Current Gallios provider images should be 8 tags under gallio-providers/*-service.');
console.log('Rebuild with: pnpm providers:up  or  pnpm stack:up');
