import { readFileSync } from 'fs';
import { join } from 'path';
import type { DataDomainKey, UseCaseKey } from '@gallio/connector-contracts';

export interface UseCaseConfigEntry {
  domains: DataDomainKey[];
  rules_variant: string;
  model_variant: string;
}

export type UseCaseConfig = Record<UseCaseKey, UseCaseConfigEntry>;

const configPath = join(__dirname, '..', 'use_case_config.json');
const config = JSON.parse(readFileSync(configPath, 'utf8')) as UseCaseConfig;

export const USE_CASE_CONFIG = config;

/** The product keys, in config order. A fintech subscribes to these. */
export function getUseCaseKeys(): UseCaseKey[] {
  return Object.keys(USE_CASE_CONFIG) as UseCaseKey[];
}

export function getDomains(useCase: UseCaseKey): DataDomainKey[] {
  return USE_CASE_CONFIG[useCase].domains;
}

export function getVariants(useCase: UseCaseKey): {
  rules_variant: string;
  model_variant: string;
} {
  const entry = USE_CASE_CONFIG[useCase];
  return {
    rules_variant: entry.rules_variant,
    model_variant: entry.model_variant,
  };
}
