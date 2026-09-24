import type { ProviderDomain } from '../config/load-config.js';

/** Allowed `include[]` values for this provider domain (matches docs/openapi.yaml). */
export const DOMAIN_INCLUDE_ENUM: Record<ProviderDomain, string[]> = {
  commercial_bank: [
    'accounts',
    'transactions',
    'daily_balances',
    'loans',
    'repayments',
    'cards',
    'fixed_deposits',
  ],
  credit_bureau: ['credit_accounts', 'repayment_history', 'defaults', 'credit_inquiries'],
  digital_wallet: ['wallets', 'transactions'],
  utility: ['utility_accounts', 'monthly_bills', 'bill_payments'],
  tax_authority: ['tax_returns', 'tax_payments', 'business_registrations', 'sales_tax_profiles'],
  telco: ['connections', 'postpaid_bills', 'recharge_history', 'device_history'],
  investment: ['investment_accounts', 'holdings', 'transactions', 'dividend_payments'],
  ecommerce: ['orders', 'order_items', 'payments', 'refunds', 'store', 'stores', 'products'],
};

export const DOMAIN_EXPORT_META: Record<
  ProviderDomain,
  { identityHint: string; dateRange: boolean; responseRootKeys: string[] }
> = {
  commercial_bank: {
    identityHint: 'Provide at least one of: `cnic`, `brn`.',
    dateRange: true,
    responseRootKeys: ['accounts', 'loans', 'cards'],
  },
  credit_bureau: {
    identityHint: 'Provide at least one of: `cnic`, `brn`.',
    dateRange: false,
    responseRootKeys: ['credit_accounts'],
  },
  digital_wallet: {
    identityHint: 'Provide at least one of: `cnic`, `mobile_number`.',
    dateRange: true,
    responseRootKeys: ['wallets'],
  },
  utility: {
    identityHint: 'Provide at least one of: `cnic`, `brn`.',
    dateRange: false,
    responseRootKeys: ['utility_accounts'],
  },
  tax_authority: {
    identityHint: 'Provide at least one of: `cnic`, `brn`, `ntn`.',
    dateRange: false,
    responseRootKeys: ['tax_returns', 'tax_payments'],
  },
  telco: {
    identityHint: 'Provide at least one of: `cnic`, `brn`, `mobile_number`.',
    dateRange: false,
    responseRootKeys: ['connections'],
  },
  investment: {
    identityHint: 'Provide at least one of: `cnic`, `brn`.',
    dateRange: false,
    responseRootKeys: ['investment_accounts', 'holdings'],
  },
  ecommerce: {
    identityHint: 'Provide at least one of: `brn`, `mobile_number`.',
    dateRange: false,
    responseRootKeys: ['stores', 'products', 'orders'],
  },
};

export function buildExportRequestSchema(domain: ProviderDomain) {
  const includeEnum = DOMAIN_INCLUDE_ENUM[domain];
  const meta = DOMAIN_EXPORT_META[domain];

  const properties: Record<string, unknown> = {
    cnic: {
      type: 'string',
      example: '42101-1234567-1',
      description: 'Individual CNIC (when supported for this domain)',
    },
    brn: {
      type: 'string',
      example: 'BRN-424012222224',
      description: 'Business registration number (when supported for this domain)',
    },
    ntn: {
      type: 'string',
      example: '4210112345671',
      description: 'Tax NTN (FBR / tax authority)',
    },
    mobile_number: {
      type: 'string',
      example: '0300-1234567',
      description: 'MSISDN (wallet / telco / some e-commerce)',
    },
    include: {
      type: 'array',
      items: { type: 'string', enum: includeEnum },
      description:
        'Optional data slices. **Response body only contains sections you list** (plus identity). ' +
        'Omit `include` to use connector default profile for this domain.',
    },
  };

  if (meta.dateRange) {
    properties.start_date = {
      type: 'string',
      format: 'date',
      example: '2025-08-05',
      description: 'Filter historical rows (e.g. transactions) from this date',
    };
    properties.end_date = {
      type: 'string',
      format: 'date',
      example: '2026-08-05',
      description: 'Filter historical rows until this date',
    };
  }

  return {
    type: 'object',
    description:
      `Gallios export body for **${domain}**. ${meta.identityHint} ` +
      'All eight domain variants: `docs/openapi.yaml`.',
    properties,
  };
}

export function buildExportResponseSchema(domain: ProviderDomain) {
  const meta = DOMAIN_EXPORT_META[domain];
  return {
    type: 'object',
    description:
      '201 export payload. Top-level keys depend on `include[]` and domain ' +
      `(typical roots: ${meta.responseRootKeys.join(', ')}).`,
    additionalProperties: true,
    properties: {
      provider_id: { type: 'string' },
      provider_name: { type: 'string' },
      identity: { type: 'object', additionalProperties: true },
    },
  };
}
