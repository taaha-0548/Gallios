import type { DataDomainKey } from '@gallio/connector-contracts';

const CORRELATION = 'a1b2c3d4-e5f6-7890-abcd-ef1234567890';
const CUSTOMER = '42101-1234567-1';
const FETCHED = '2026-08-03T08:30:00.000Z';

const holderOk = {
  accountMatch: true,
  sharingAllowed: true,
  denialReason: null,
};

/** `POST /v1/fetch` body examples — one per Gallios data domain. */
export const CONNECTOR_FETCH_BODY_EXAMPLES: Record<
  DataDomainKey,
  { summary: string; value: Record<string, unknown> }
> = {
  banking: {
    summary: 'Banking — HBL',
    value: {
      correlationId: CORRELATION,
      customerId: CUSTOMER,
      domain: 'banking',
      institutionId: 'hbl',
      useCase: 'bnpl',
      consentReceipt: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.example',
    },
  },
  wallet: {
    summary: 'Wallet — JazzCash',
    value: {
      correlationId: CORRELATION,
      customerId: CUSTOMER,
      domain: 'wallet',
      institutionId: 'jazzcash',
      useCase: 'bnpl',
    },
  },
  bureau: {
    summary: 'Credit bureau — DataCheck',
    value: {
      correlationId: CORRELATION,
      customerId: CUSTOMER,
      domain: 'bureau',
      institutionId: 'datacheck',
      useCase: 'car_loan',
    },
  },
  fbr: {
    summary: 'FBR — tax authority',
    value: {
      correlationId: CORRELATION,
      customerId: CUSTOMER,
      domain: 'fbr',
      institutionId: 'fbr',
      useCase: 'sme_lending',
    },
  },
  telco: {
    summary: 'Telco — Jazz',
    value: {
      correlationId: CORRELATION,
      customerId: CUSTOMER,
      domain: 'telco',
      institutionId: 'jazz',
      useCase: 'bnpl',
    },
  },
  utility: {
    summary: 'Utility — LESCO',
    value: {
      correlationId: CORRELATION,
      customerId: CUSTOMER,
      domain: 'utility',
      institutionId: 'lesco',
      useCase: 'home_loan',
    },
  },
  investment: {
    summary: 'Investment — MCB Asset',
    value: {
      correlationId: CORRELATION,
      customerId: CUSTOMER,
      domain: 'investment',
      institutionId: 'mcb_asset',
      useCase: 'home_loan',
    },
  },
  ecommerce: {
    summary: 'E-commerce — Daraz merchant',
    value: {
      correlationId: CORRELATION,
      customerId: 'BRN-424012222224',
      domain: 'ecommerce',
      institutionId: 'daraz_merchant',
      useCase: 'sme_lending',
    },
  },
};

/** Normalized `features` shapes from `@gallio/export-to-features` projection. */
export const CONNECTOR_FRAGMENT_RESPONSE_EXAMPLES: Record<
  DataDomainKey,
  { summary: string; value: Record<string, unknown> }
> = {
  banking: {
    summary: 'Banking fragment',
    value: {
      schemaVersion: 1,
      domain: 'banking',
      institutionId: 'hbl',
      fetchedAt: FETCHED,
      holderStatus: holderOk,
      features: {
        currency: 'PKR',
        lookbackDays: 365,
        customerProfile: { annualIncomeDeclared: 2400000, employmentType: 'salaried' },
        accounts: [{ accountType: 'current', status: 'active', currentBalance: 125000 }],
        loans: [],
        cards: [],
        monthlyIncomeEstimate: 200000,
        monthlyDebtService: 0,
        totalBalance: 125000,
      },
    },
  },
  wallet: {
    summary: 'Wallet fragment',
    value: {
      schemaVersion: 1,
      domain: 'wallet',
      institutionId: 'jazzcash',
      fetchedAt: FETCHED,
      holderStatus: holderOk,
      features: {
        wallets: [{ wallet_id: 'JC-001', wallet_type: 'consumer', currency: 'PKR' }],
      },
    },
  },
  bureau: {
    summary: 'Bureau fragment',
    value: {
      schemaVersion: 1,
      domain: 'bureau',
      institutionId: 'datacheck',
      fetchedAt: FETCHED,
      holderStatus: holderOk,
      features: {
        reportDate: '2026-08-05',
        totalOutstanding: 450000,
        utilizationRatio: 0.35,
        delinquencies30d: 0,
        delinquencies90d: 0,
        openTradelines: 1,
        activeDefaults: 0,
      },
    },
  },
  fbr: {
    summary: 'FBR fragment',
    value: {
      schemaVersion: 1,
      domain: 'fbr',
      institutionId: 'fbr',
      fetchedAt: FETCHED,
      holderStatus: holderOk,
      features: {
        taxpayerType: 'individual',
        filingStatus: 'compliant',
        lastReturnPeriod: '2025-06',
        declaredAnnualIncome: 2400000,
        taxPaid: 180000,
      },
    },
  },
  telco: {
    summary: 'Telco fragment',
    value: {
      schemaVersion: 1,
      domain: 'telco',
      institutionId: 'jazz',
      fetchedAt: FETCHED,
      holderStatus: holderOk,
      features: {
        connections: [{ msisdn: '0300-1234567', connection_type: 'postpaid' }],
        tenureMonths: 36,
        avgBillPaymentOnTimeRate12m: 0.95,
      },
    },
  },
  utility: {
    summary: 'Utility fragment',
    value: {
      schemaVersion: 1,
      domain: 'utility',
      institutionId: 'lesco',
      fetchedAt: FETCHED,
      holderStatus: holderOk,
      features: {
        connections: [{ account_number: 'KE-88421', utility_type: 'electric', status: 'active' }],
      },
    },
  },
  investment: {
    summary: 'Investment fragment',
    value: {
      schemaVersion: 1,
      domain: 'investment',
      institutionId: 'mcb_asset',
      fetchedAt: FETCHED,
      holderStatus: holderOk,
      features: {
        totalPortfolioValue: 850000,
        investment_accounts: [{ account_id: 'INV-001', portfolio_value: 850000 }],
      },
    },
  },
  ecommerce: {
    summary: 'E-commerce fragment',
    value: {
      schemaVersion: 1,
      domain: 'ecommerce',
      institutionId: 'daraz_merchant',
      fetchedAt: FETCHED,
      holderStatus: holderOk,
      features: {
        merchant: { brn: 'BRN-424012222224' },
        stores: [{ store_id: 'STORE-1', name: 'Demo Store' }],
        orders: [],
      },
    },
  },
};
