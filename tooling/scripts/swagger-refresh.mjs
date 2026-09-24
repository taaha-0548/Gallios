#!/usr/bin/env node
/**
 * Rebuild Swagger-related artifacts and restart Docker services that embed them.
 * Hybrid dev: restart `pnpm dev` after this for platform /docs/export + scoring UI.
 */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const shell = process.platform === 'win32';

function run(cmd, args) {
  const r = spawnSync(cmd, args, { stdio: 'inherit', cwd: root, shell });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

console.log('\n[swagger:refresh] build @gallio/provider-common…\n');
run('pnpm', ['--filter', '@gallio/provider-common', 'build']);

console.log('\n[swagger:refresh] rebuild provider images (scoring profile)…\n');
run('node', ['tooling/scripts/compose-providers-build.mjs', 'scoring']);

console.log('\n[swagger:refresh] recreate scoring provider containers…\n');
run('docker', [
  'compose',
  '-f',
  'infra/docker/docker-compose.providers.yml',
  '--profile',
  'scoring',
  'up',
  '-d',
  '--force-recreate',
]);

console.log('\n[swagger:refresh] rebuild + restart connector-stubs…\n');
run('docker', [
  'compose',
  '-f',
  'infra/docker/docker-compose.yml',
  'build',
  'connector-stubs',
]);
run('docker', [
  'compose',
  '-f',
  'infra/docker/docker-compose.yml',
  'up',
  '-d',
  'connector-stubs',
]);

console.log(`
[swagger:refresh] done.

• All-domain export Swagger (openapi.yaml): restart platform → http://localhost:3000/docs/export
  (Ctrl+C then \`pnpm dev\` if platform runs on host)

• Per-provider export (patched include enum + examples): http://localhost:3001/docs etc.

• Connector fetch examples: http://localhost:8080/docs
`);
