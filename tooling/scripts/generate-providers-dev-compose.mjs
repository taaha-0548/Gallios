#!/usr/bin/env node
/**
 * Generates docker-compose.providers.dev.yml (watch mode volume overrides).
 * Run after adding provider services: node tooling/scripts/generate-providers-dev-compose.mjs
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const out = join(root, 'infra/docker/docker-compose.providers.dev.yml');

const groups = [
  {
    anchor: 'bank-dev',
    app: 'bank-service',
    image: 'gallio-providers/bank-service:dev',
    services: ['bank001-server', 'bank002-server', 'bank003-server', 'bank004-server', 'bank005-server'],
  },
  {
    anchor: 'bureau-dev',
    app: 'bureau-service',
    image: 'gallio-providers/bureau-service:dev',
    services: ['cb001-server'],
  },
  {
    anchor: 'wallet-dev',
    app: 'wallet-service',
    image: 'gallio-providers/wallet-service:dev',
    services: ['wal001-server', 'wal002-server', 'wal003-server', 'wal004-server'],
  },
  {
    anchor: 'utility-dev',
    app: 'utility-service',
    image: 'gallio-providers/utility-service:dev',
    services: ['utl001-server', 'utl002-server', 'utl003-server', 'utl004-server', 'utl005-server'],
  },
  {
    anchor: 'fbr-dev',
    app: 'fbr-service',
    image: 'gallio-providers/fbr-service:dev',
    services: ['fbr001-server'],
  },
  {
    anchor: 'telco-dev',
    app: 'telco-service',
    image: 'gallio-providers/telco-service:dev',
    services: ['tel001-server', 'tel002-server', 'tel003-server', 'tel004-server'],
  },
  {
    anchor: 'investment-dev',
    app: 'investment-service',
    image: 'gallio-providers/investment-service:dev',
    services: ['inv001-server', 'inv002-server', 'inv003-server', 'inv004-server', 'inv005-server'],
  },
  {
    anchor: 'ecommerce-dev',
    app: 'ecommerce-service',
    image: 'gallio-providers/ecommerce-service:dev',
    services: ['eco001-server', 'eco002-server', 'eco003-server'],
  },
];

const lines = [
  '# Auto-generated — node tooling/scripts/generate-providers-dev-compose.mjs',
  '# Dev override: nest --watch + mount app + provider-common src (use with docker-compose.providers.yml).',
  '#',
  '#   docker compose -f infra/docker/docker-compose.providers.yml \\',
  '#     -f infra/docker/docker-compose.providers.dev.yml --profile scoring up -d --build',
  '',
  'name: gallio-providers',
  '',
  'x-provider-watch-env: &provider-watch-env',
  '  NODE_ENV: development',
  '  CHOKIDAR_USEPOLLING: "true"',
  '  WATCHPACK_POLLING: "true"',
  '',
];

for (const g of groups) {
  lines.push(`x-${g.anchor}: &${g.anchor}`);
  lines.push('  build:');
  lines.push('    context: ../..');
  lines.push('    dockerfile: infra/docker/provider.Dockerfile.dev');
  lines.push('    args:');
  lines.push(`      APP_NAME: ${g.app}`);
  lines.push(`  image: ${g.image}`);
  lines.push('  volumes:');
  lines.push(`    - ../../apps/${g.app}/src:/app/apps/${g.app}/src`);
  lines.push('    - ../../libs/provider-common/src:/app/libs/provider-common/src');
  lines.push('  environment:');
  lines.push('    <<: *provider-watch-env');
  lines.push('');
}

lines.push('services:');
for (const g of groups) {
  for (const svc of g.services) {
    lines.push(`  ${svc}:`);
    lines.push(`    <<: *${g.anchor}`);
    lines.push('');
  }
}

writeFileSync(out, `${lines.join('\n').trimEnd()}\n`, 'utf8');
console.log(`Wrote ${out}`);
