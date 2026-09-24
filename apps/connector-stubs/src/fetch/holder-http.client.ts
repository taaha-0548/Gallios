import { Injectable, Logger } from '@nestjs/common';
import type {
  ConnectorFetchRequest,
  NormalizedFragment,
} from '@gallio/connector-contracts';
import {
  buildExportRequest,
  mapExportToFragment,
} from '@gallio/export-to-features';
import { RegistryService, type RegistryEntry } from '../registry/registry.service';
import {
  ReceiptVerifyError,
  resolveReceiptSecret,
  verifyReceiptJwt,
} from './verify-receipt-jwt';

@Injectable()
export class HolderHttpClient {
  private readonly logger = new Logger(HolderHttpClient.name);

  constructor(private readonly registry: RegistryService) {}

  async fetchHolder(req: ConnectorFetchRequest): Promise<NormalizedFragment> {
    const entry = this.registry.resolve(req.domain, req.institutionId);
    if (!entry) {
      throw new HolderNotRegisteredError();
    }

    if (req.domain === 'banking') {
      const denied = this.bankingReceiptDenial(req);
      if (denied) return denied;
    }

    const useExport = entry.exportPath ?? '/api/export';
    const apiKey = this.resolveApiKey(entry);
    const url = `${entry.baseUrl}${useExport}`;
    const body = buildExportRequest(req);
    const started = Date.now();

    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
      };
      if (req.domain === 'banking' && req.consentReceipt) {
        headers['x-consent-receipt'] = req.consentReceipt;
      }

      const res = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
      });
      const text = await res.text();
      let parsed: Record<string, unknown> = {};
      try {
        parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
      } catch {
        parsed = { raw: text };
      }

      this.logger.log(
        `Export ${req.domain}:${req.institutionId} → HTTP ${res.status} (${Date.now() - started}ms)`,
      );

      if (res.status === 404) {
        return mapExportToFragment(req, parsed, 404);
      }
      if (res.status === 401) {
        throw new HolderUpstreamError(401);
      }
      if (res.status === 403 && req.domain === 'banking') {
        const reason = extractDenialReason(parsed) ?? 'consent_missing';
        return consentDeniedFragment(req, reason);
      }
      if (!res.ok) {
        throw new HolderUpstreamError(res.status);
      }
      return mapExportToFragment(req, parsed, 201);
    } catch (err: unknown) {
      if (
        err instanceof HolderNotRegisteredError ||
        err instanceof HolderUpstreamError
      ) {
        throw err;
      }
      this.logger.warn(
        `Export failed ${req.domain}:${req.institutionId}: ${err instanceof Error ? err.message : err}`,
      );
      throw err;
    }
  }

  /**
   * Fail closed before calling the bank: missing/invalid/expired receipt
   * returns a fragment (not 503) so scoring aggregation can record denialReason.
   */
  private bankingReceiptDenial(
    req: ConnectorFetchRequest,
  ): NormalizedFragment | null {
    if (!req.consentReceipt) {
      return consentDeniedFragment(req, 'consent_missing');
    }
    try {
      const claims = verifyReceiptJwt(req.consentReceipt, resolveReceiptSecret());
      if (
        claims.institutionId !== req.institutionId ||
        claims.domain !== 'banking'
      ) {
        return consentDeniedFragment(req, 'consent_missing');
      }
      return null;
    } catch (err: unknown) {
      if (err instanceof ReceiptVerifyError) {
        return consentDeniedFragment(req, err.reason);
      }
      return consentDeniedFragment(req, 'consent_missing');
    }
  }

  private resolveApiKey(entry: RegistryEntry): string {
    if (entry.apiKey) return entry.apiKey;
    if (entry.apiKeyEnv) {
      const v = process.env[entry.apiKeyEnv];
      if (v) return v;
    }
    throw new Error(
      `No API key configured for ${entry.providerId ?? 'provider'} (apiKeyEnv=${
        entry.apiKeyEnv ?? '(none)'
      })`,
    );
  }
}

export function consentDeniedFragment(
  req: ConnectorFetchRequest,
  denialReason: string,
): NormalizedFragment {
  return {
    schemaVersion: 1,
    domain: req.domain,
    institutionId: req.institutionId,
    fetchedAt: new Date().toISOString(),
    holderStatus: {
      accountMatch: false,
      sharingAllowed: false,
      denialReason,
    },
    features: {},
  };
}

function extractDenialReason(parsed: Record<string, unknown>): string | null {
  if (typeof parsed.denialReason === 'string') return parsed.denialReason;
  const nested = parsed.error;
  if (nested && typeof nested === 'object' && nested !== null) {
    const reason = (nested as Record<string, unknown>).denialReason;
    if (typeof reason === 'string') return reason;
  }
  return null;
}

export class HolderNotRegisteredError extends Error {
  name = 'HolderNotRegisteredError';
}

export class HolderNotFoundError extends Error {
  name = 'HolderNotFoundError';
}

export class HolderUpstreamError extends Error {
  constructor(public status: number) {
    super(`Holder returned ${status}`);
  }
}
