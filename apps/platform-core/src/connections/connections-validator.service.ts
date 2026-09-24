import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import type {
  DataDomainKey,
  DataHolderConnection,
  UseCaseKey,
} from '@gallio/connector-contracts';
import { getDomains } from '@gallio/use-case-config';
import * as fs from 'fs';
import * as path from 'path';

interface RegistryEntry {
  baseUrl?: string;
  providerId?: string;
  apiKey?: string;
  apiKeyEnv?: string;
  exportPath?: string;
}

/**
 * Known institution registry (`infra/docker/institution-registry.json`) used to
 * validate that requested `institutionId`s are registered for their domain.
 * Mirrors the same source connector-stubs resolves against.
 */
function loadRegistry(): Record<string, RegistryEntry> {
  const candidates = [
    process.env.INSTITUTION_REGISTRY_PATH,
    path.join(process.cwd(), 'infra/docker/institution-registry.json'),
    path.join(process.cwd(), '../../infra/docker/institution-registry.json'),
    path.join(__dirname, '../../../../infra/docker/institution-registry.json'),
  ].filter(Boolean) as string[];
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) {
        return JSON.parse(fs.readFileSync(p, 'utf8')) as Record<
          string,
          RegistryEntry
        >;
      }
    } catch {
      // try next candidate
    }
  }
  return {};
}

@Injectable()
export class ConnectionsValidatorService {
  private readonly logger = new Logger(ConnectionsValidatorService.name);
  private readonly registry = loadRegistry();

  validate(useCase: UseCaseKey, connections: DataHolderConnection[]) {
    if (!connections?.length) {
      throw new BadRequestException({ code: 'INVALID_REQUEST' });
    }
    const allowed = new Set(getDomains(useCase));
    const seen = new Set<string>();
    const presentDomains = new Set<DataDomainKey>();
    for (const c of connections) {
      if (!allowed.has(c.domain)) {
        throw new BadRequestException({ code: 'DOMAIN_NOT_ALLOWED' });
      }
      if (
        !this.registry[`${c.domain}:${c.institutionId}`] &&
        !this.registry[`${c.institutionId}`]
      ) {
        throw new BadRequestException({
          code: 'INSTITUTION_NOT_REGISTERED',
          message: `Institution '${c.institutionId}' is not registered for domain '${c.domain}'`,
        });
      }
      const key = `${c.domain}:${c.institutionId}`;
      if (!seen.has(key)) {
        seen.add(key);
        presentDomains.add(c.domain);
      }
    }
    for (const d of getDomains(useCase)) {
      if (!presentDomains.has(d)) {
        throw new BadRequestException({ code: 'MISSING_REQUIRED_DOMAIN' });
      }
    }
    return [...seen].map((key) => {
      const [domain, institutionId] = key.split(':');
      return { domain: domain as DataDomainKey, institutionId };
    });
  }
}
