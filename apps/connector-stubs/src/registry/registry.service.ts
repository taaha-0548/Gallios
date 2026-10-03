import { Injectable, OnModuleInit } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import { applyRegistryOverrides } from '@gallio/connector-contracts';

export interface RegistryEntry {
  baseUrl: string;
  publicBaseUrl?: string;
  providerId?: string;
  apiKey?: string;
  apiKeyEnv?: string;
  exportPath?: string;
}

@Injectable()
export class RegistryService implements OnModuleInit {
  private map = new Map<string, RegistryEntry>();

  onModuleInit() {
    let registryPath =
      process.env.INSTITUTION_REGISTRY_PATH ??
      'infra/docker/institution-registry.json';

    if (!fs.existsSync(registryPath)) {
      const fallbackPath = path.resolve(
        __dirname,
        '../../../../infra/docker/institution-registry.json',
      );
      if (fs.existsSync(fallbackPath)) {
        registryPath = fallbackPath;
      }
    }

    const raw = JSON.parse(fs.readFileSync(registryPath, 'utf8')) as Record<
      string,
      RegistryEntry
    >;
    applyRegistryOverrides(raw, process.env);          // hosted platforms assign addresses at deploy time: see registry-overrides.ts
    for (const [key, value] of Object.entries(raw)) {
      this.map.set(key, value);
    }
  }

  resolve(domain: string, institutionId: string): RegistryEntry | undefined {
    return this.map.get(`${domain}:${institutionId}`);
  }
}
