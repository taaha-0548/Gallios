import type { ProviderDomain } from '../config/load-config.js';

export interface DomainExportExamplePair {
  request: Record<string, unknown>;
  response: Record<string, unknown>;
}

/** Request/response samples aligned with `docs/openapi.yaml` (per provider domain). */
export const DOMAIN_EXPORT_EXAMPLES: Record<ProviderDomain, DomainExportExamplePair> = {
  commercial_bank: {
    request: {
      cnic: '42101-1234567-1',
      include: ['accounts', 'transactions', 'loans', 'cards', 'daily_balances'],
      start_date: '2025-08-05',
      end_date: '2026-08-05',
    },
    response: {
      provider_id: 'BANK001',
      provider_name: 'HBL',
      identity: {
        type: 'individual',
        cnic: '42101-1234567-1',
        first_name: 'Demo',
        last_name: 'Customer',
        annual_income_declared: 2400000,
      },
      accounts: [
        {
          account_number: 'PK-42101-001',
          account_type: 'Current',
          currency: 'PKR',
          status: 'Active',
          transactions: [
            {
              transaction_date: '2026-06-15T14:32:00Z',
              amount: 85000,
              direction: 'CREDIT',
              transaction_type: 'SALARY',
              running_balance: 125000,
            },
          ],
        },
      ],
      loans: [],
    },
  },
  credit_bureau: {
    request: {
      cnic: '42101-1234567-1',
      include: ['credit_accounts', 'repayment_history', 'defaults', 'credit_inquiries'],
    },
    response: {
      provider_id: 'CB001',
      provider_name: 'National Credit Bureau',
      identity: { cnic: '42101-1234567-1' },
      credit_accounts: [
        {
          lender_name: 'HBL',
          product_type: 'personal_loan',
          outstanding_balance: 450000,
          status: 'current',
        },
      ],
    },
  },
  digital_wallet: {
    request: {
      mobile_number: '0300-1234567',
      include: ['wallets', 'transactions'],
      start_date: '2025-08-05',
      end_date: '2026-08-05',
    },
    response: {
      provider_id: 'WAL001',
      provider_name: 'JazzCash',
      identity: { cnic: '42101-1234567-1', phone_number: '0300-1234567' },
      wallets: [
        {
          wallet_id: 'JC-001',
          wallet_type: 'consumer',
          currency: 'PKR',
          status: 'active',
        },
      ],
    },
  },
  utility: {
    request: {
      cnic: '42101-1234567-1',
      include: ['utility_accounts', 'monthly_bills', 'bill_payments'],
    },
    response: {
      provider_id: 'UTL001',
      provider_name: 'K-Electric',
      identity: { cnic: '42101-1234567-1' },
      utility_accounts: [
        {
          account_number: 'KE-88421',
          utility_type: 'electric',
          status: 'active',
        },
      ],
    },
  },
  tax_authority: {
    request: {
      ntn: '4210112345671',
      include: ['tax_returns', 'tax_payments', 'sales_tax_profiles'],
    },
    response: {
      provider_id: 'FBR001',
      provider_name: 'Federal Board of Revenue',
      identity: { ntn: '4210112345671' },
      tax_returns: [
        {
          tax_year: 2025,
          gross_income: 2400000,
          tax_paid: 180000,
          filing_status: 'filed',
        },
      ],
    },
  },
  telco: {
    request: {
      cnic: '42101-1234567-1',
      include: ['connections', 'postpaid_bills', 'recharge_history'],
    },
    response: {
      provider_id: 'TEL001',
      provider_name: 'Jazz',
      identity: { cnic: '42101-1234567-1' },
      connections: [
        {
          msisdn: '0300-1234567',
          connection_type: 'postpaid',
          status: 'active',
        },
      ],
    },
  },
  investment: {
    request: {
      cnic: '42101-1234567-1',
      include: ['investment_accounts', 'holdings', 'transactions'],
    },
    response: {
      provider_id: 'INV001',
      provider_name: 'AKD Securities',
      identity: { cnic: '42101-1234567-1' },
      investment_accounts: [
        {
          account_id: 'INV-001',
          portfolio_value: 850000,
          currency: 'PKR',
        },
      ],
    },
  },
  ecommerce: {
    request: {
      brn: 'BRN-424012222224',
      include: ['stores', 'products', 'orders'],
    },
    response: {
      provider_id: 'ECO001',
      provider_name: 'Daraz',
      identity: { brn: 'BRN-424012222224', business_name: 'Demo Merchant' },
      stores: [{ store_id: 'STORE-1', name: 'Demo Store' }],
      orders: [],
    },
  },
};

export function withProviderMetadata(
  pair: DomainExportExamplePair,
  providerId: string,
  providerName: string,
): DomainExportExamplePair {
  return {
    request: pair.request,
    response: {
      ...pair.response,
      provider_id: providerId,
      provider_name: providerName,
    },
  };
}
