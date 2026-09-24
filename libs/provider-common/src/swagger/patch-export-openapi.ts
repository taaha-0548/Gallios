import type { ProviderConfig } from '../config/load-config.js';
import {
  DOMAIN_EXPORT_EXAMPLES,
  withProviderMetadata,
} from './domain-export-examples.js';
import {
  buildExportRequestSchema,
  buildExportResponseSchema,
  DOMAIN_INCLUDE_ENUM,
} from './domain-export-schema.js';

function pickResponseForInclude(
  full: Record<string, unknown>,
  include: string[],
): Record<string, unknown> {
  const out: Record<string, unknown> = {
    provider_id: full.provider_id,
    provider_name: full.provider_name,
    identity: full.identity,
  };
  for (const key of include) {
    if (key in full) out[key] = full[key];
    if (key === 'transactions' && full.accounts) out.accounts = full.accounts;
  }
  for (const k of Object.keys(full)) {
    if (['provider_id', 'provider_name', 'identity'].includes(k)) continue;
    if (include.some((i) => k.startsWith(i.replace(/s$/, '')) || k === i || k.includes(i))) {
      out[k] ??= full[k];
    }
  }
  return out;
}

/** Inject domain-specific schema + multiple request/response examples into POST /api/export. */
export function patchExportOpenApiForDomain(
  document: { paths?: Record<string, unknown> },
  config: ProviderConfig,
): void {
  const base = DOMAIN_EXPORT_EXAMPLES[config.providerDomain];
  if (!base) return;

  const { request, response } = withProviderMetadata(
    base,
    config.providerId,
    config.providerName,
  );

  const includeEnum = DOMAIN_INCLUDE_ENUM[config.providerDomain];
  const minimalInclude = [includeEnum[0]];
  const minimalRequest: Record<string, unknown> = {
    ...request,
    include: minimalInclude,
  };
  delete minimalRequest.start_date;
  delete minimalRequest.end_date;

  const minimalResponse = pickResponseForInclude(response, minimalInclude);

  const paths = document.paths;
  const pathKey = Object.keys(paths ?? {}).find((k) =>
    k.replace(/^\//, '').endsWith('api/export'),
  );
  if (!pathKey || !paths) return;

  const post = (paths[pathKey] as { post?: Record<string, unknown> })?.post;
  if (!post) return;

  const requestExamples: Record<string, { summary: string; description?: string; value: unknown }> =
    {
      full_include: {
        summary: 'Full include[] (richest response)',
        description: 'All common slices for this domain; use Examples on 201 for matching body.',
        value: request,
      },
      minimal_include: {
        summary: 'Minimal include[] (smaller response)',
        description: 'Only the first allowed slice — response omits other relational sections.',
        value: minimalRequest,
      },
    };

  if (config.providerDomain === 'commercial_bank') {
    requestExamples.business_brn = {
      summary: 'Business identity (BRN)',
      value: {
        brn: 'BRN-424012222224',
        include: ['accounts', 'loans'],
      },
    };
  }
  if (config.providerDomain === 'digital_wallet') {
    requestExamples.mobile_only = {
      summary: 'Lookup by mobile_number',
      value: {
        mobile_number: '0300-1234567',
        include: ['wallets', 'transactions'],
      },
    };
  }
  if (config.providerDomain === 'tax_authority') {
    requestExamples.ntn_only = {
      summary: 'Lookup by NTN',
      value: {
        ntn: '4210112345671',
        include: ['tax_returns', 'tax_payments'],
      },
    };
  }

  post.requestBody = {
    required: true,
    content: {
      'application/json': {
        schema: buildExportRequestSchema(config.providerDomain),
        examples: requestExamples,
      },
    },
  };

  const responses = (post.responses ??= {}) as Record<string, unknown>;
  responses['201'] = {
    description:
      'Export payload. **Shape varies by `include[]` and identity** — only requested sections are returned.',
    content: {
      'application/json': {
        schema: buildExportResponseSchema(config.providerDomain),
        examples: {
          full_include: {
            summary: '201 — full include[]',
            value: response,
          },
          minimal_include: {
            summary: '201 — minimal include[]',
            value: minimalResponse,
          },
        },
      },
    },
  };

  responses['400'] ??= {
    description: 'No identity field (cnic, brn, ntn, mobile_number)',
  };
  responses['404'] ??= {
    description: 'Identity not found in this provider database',
  };
}
