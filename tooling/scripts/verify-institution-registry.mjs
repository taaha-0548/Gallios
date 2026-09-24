#!/usr/bin/env node
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');
const registryPath = path.join(root, 'infra/docker/institution-registry.json');
const composePath = path.join(root, 'infra/docker/docker-compose.providers.yml');

const registry = JSON.parse(fs.readFileSync(registryPath, 'utf8'));
const compose = fs.readFileSync(composePath, 'utf8');

const registryHosts = [
  ...new Set(
    Object.values(registry).map((e) =>
      e.baseUrl.replace(/^http:\/\//, '').replace(/:3000$/, ''),
    ),
  ),
].sort();

const composeHosts = [
  ...compose.matchAll(/^\s{2}([a-z0-9]+-server):/gm),
].map((m) => m[1]).sort();

const expectedCount = 28;
const registryKeys = Object.keys(registry);

if (registryKeys.length !== expectedCount) {
  console.error(
    `❌ institution-registry.json has ${registryKeys.length} entries, expected ${expectedCount}`,
  );
  process.exit(1);
}

if (composeHosts.length !== expectedCount) {
  console.error(
    `❌ docker-compose.providers.yml has ${composeHosts.length} *-server services, expected ${expectedCount}`,
  );
  process.exit(1);
}

const missingInCompose = registryHosts.filter((h) => !composeHosts.includes(h));
const missingInRegistry = composeHosts.filter((h) => !registryHosts.includes(h));

if (missingInCompose.length || missingInRegistry.length) {
  console.error('❌ Registry ↔ compose mismatch');
  if (missingInCompose.length) {
    console.error('  In registry but not compose:', missingInCompose.join(', '));
  }
  if (missingInRegistry.length) {
    console.error('  In compose but not registry:', missingInRegistry.join(', '));
  }
  process.exit(1);
}

for (const [key, entry] of Object.entries(registry)) {
  if (!entry.exportPath || entry.exportPath !== '/api/export') {
    console.error(`❌ ${key}: exportPath must be /api/export`);
    process.exit(1);
  }
  if (!entry.apiKey && !entry.apiKeyEnv) {
    console.error(`❌ ${key}: missing apiKey / apiKeyEnv`);
    process.exit(1);
  }
  if (key.startsWith('banking:') && !entry.publicBaseUrl) {
    console.error(`❌ ${key}: banking entries require publicBaseUrl (host-reachable authorizeUrl)`);
    process.exit(1);
  }
}

console.log(
  `✅ Institution registry: ${registryKeys.length} providers aligned with compose services`,
);
