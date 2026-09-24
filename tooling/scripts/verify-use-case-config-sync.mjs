#!/usr/bin/env node
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const configPath = path.join(
  __dirname,
  '../../packages/use-case-config/use_case_config.json',
);

if (!fs.existsSync(configPath)) {
  console.error(`❌ Config file missing at: ${configPath}`);
  process.exit(1);
}

try {
  const raw = fs.readFileSync(configPath, 'utf8');
  const config = JSON.parse(raw);

  const requiredUseCases = ['bnpl', 'car_loan', 'home_loan', 'sme_lending'];
  const validDomains = [
    'ecommerce',
    'utility',
    'telco',
    'investment',
    'banking',
    'wallet',
    'bureau',
    'fbr',
  ];

  for (const uc of requiredUseCases) {
    if (!config[uc]) {
      throw new Error(`Missing use case definition: ${uc}`);
    }
    const entry = config[uc];
    if (!Array.isArray(entry.domains) || entry.domains.length === 0) {
      throw new Error(`Invalid or empty domains list for use case: ${uc}`);
    }
    for (const d of entry.domains) {
      if (!validDomains.includes(d)) {
        throw new Error(`Unknown domain "${d}" in use case "${uc}"`);
      }
    }
    if (!entry.rules_variant || typeof entry.rules_variant !== 'string') {
      throw new Error(`Missing rules_variant for use case: ${uc}`);
    }
    if (!entry.model_variant || typeof entry.model_variant !== 'string') {
      throw new Error(`Missing model_variant for use case: ${uc}`);
    }
  }

  console.log('✅ USE_CASE_CONFIG validation passed successfully!');
} catch (err) {
  console.error('❌ USE_CASE_CONFIG validation failed:', err);
  process.exit(1);
}
