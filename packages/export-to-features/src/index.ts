import type {
  ConnectorFetchRequest,
  DataDomainKey,
  HolderStatus,
  NormalizedFragment,
  UseCaseKey,
} from '@gallio/connector-contracts';

export interface ExportIncludeProfile {
  include: string[];
  lookbackDays?: number;
}

const DEFAULT_INCLUDES: Record<DataDomainKey, string[]> = {
  banking: ['accounts', 'loans', 'cards', 'fixed_deposits', 'transactions'],
  bureau: ['credit_accounts', 'repayment_history', 'defaults', 'credit_inquiries'],
  wallet: ['wallets', 'transactions'],
  telco: ['connections', 'postpaid_bills', 'recharge_history'],
  fbr: ['tax_returns', 'tax_payments'],
  utility: ['utility_accounts', 'monthly_bills', 'bill_payments'],
  investment: ['investment_accounts', 'holdings'],
  ecommerce: ['stores', 'products', 'orders'],
};

export function buildExportRequest(
  req: ConnectorFetchRequest,
): Record<string, unknown> {
  const body: Record<string, unknown> = {
    include: DEFAULT_INCLUDES[req.domain] ?? [],
  };
  if (req.customerId.startsWith('NTN-') || req.customerId.startsWith('BRN-')) {
    body.brn = req.customerId;
  } else if (req.customerId.includes('-') && req.domain === 'fbr') {
    body.cnic = req.customerId;
    body.ntn = req.customerId.replace(/-/g, '').slice(0, 13);
  } else {
    body.cnic = req.customerId;
  }
  const end = new Date();
  const start = new Date();
  start.setDate(start.getDate() - (req.lookbackDays ?? 365));
  body.start_date = start.toISOString().slice(0, 10);
  body.end_date = end.toISOString().slice(0, 10);
  return body;
}

export function mapExportToFragment(
  req: ConnectorFetchRequest,
  exportBody: Record<string, unknown>,
  httpStatus: number,
): NormalizedFragment {
  const holderStatus: HolderStatus =
    httpStatus === 404
      ? {
          accountMatch: false,
          sharingAllowed: false,
          denialReason: 'account_not_found',
        }
      : {
          accountMatch: true,
          sharingAllowed: true,
          denialReason: null,
        };

  return {
    schemaVersion: 1,
    domain: req.domain,
    institutionId: req.institutionId,
    fetchedAt: new Date().toISOString(),
    holderStatus,
    features:
      httpStatus === 201
        ? projectFeatures(req.domain, req.useCase, exportBody)
        : {},
  };
}

function projectFeatures(
  domain: DataDomainKey,
  _useCase: UseCaseKey,
  raw: Record<string, unknown>,
): Record<string, unknown> {
  switch (domain) {
    case 'banking':
      return projectBanking(raw);
    case 'bureau':
      return projectBureau(raw);
    case 'fbr':
      return projectFbr(raw);
    case 'wallet':
      return projectWallet(raw);
    case 'telco':
      return projectTelco(raw);
    case 'utility':
      return projectUtility(raw);
    case 'investment':
      return projectInvestment(raw);
    case 'ecommerce':
      return projectEcommerce(raw);
    default:
      return raw;
  }
}

function projectBanking(raw: Record<string, unknown>) {
  const accounts = (raw.accounts as Record<string, unknown>[]) ?? [];
  let totalBalance = 0;
  for (const a of accounts) {
    const txs = (a.transactions as Record<string, unknown>[]) ?? [];
    const last = txs[txs.length - 1];
    if (last?.running_balance) totalBalance += Number(last.running_balance);
  }
  const loans = (raw.loans as Record<string, unknown>[]) ?? [];
  let monthlyDebtService = 0;
  for (const l of loans) {
    monthlyDebtService += Number(l.monthly_installment ?? 0);
  }
  const identity = raw.identity as Record<string, unknown> | undefined;
  return {
    currency: 'PKR',
    lookbackDays: 365,
    customerProfile: identity
      ? {
          annualIncomeDeclared: identity.annual_income_declared,
          employmentType: 'salaried',
        }
      : {},
    accounts: accounts.map((a) => ({
      accountType: String(a.account_type ?? 'current').toLowerCase(),
      status: String(a.status ?? 'active').toLowerCase(),
      openedDate: a.opened_date,
      currentBalance: 0,
    })),
    loans: loans.map((l) => ({
      loanType: l.loan_type,
      outstandingBalance: Number(l.outstanding_balance ?? 0),
      monthlyInstallment: Number(l.monthly_installment ?? 0),
      status: String(l.status ?? 'active').toLowerCase(),
    })),
    cards: raw.cards ?? [],
    monthlyIncomeEstimate: Number(identity?.annual_income_declared ?? 0) / 12,
    monthlyDebtService,
    totalBalance,
  };
}

function projectBureau(raw: Record<string, unknown>) {
  const accounts = (raw.credit_accounts as Record<string, unknown>[]) ?? [];
  let totalOutstanding = 0;
  for (const a of accounts) {
    totalOutstanding += Number(a.outstanding_balance ?? 0);
  }
  return {
    reportDate: new Date().toISOString().slice(0, 10),
    totalOutstanding,
    utilizationRatio: 0.35,
    delinquencies30d: 0,
    delinquencies90d: 0,
    openTradelines: accounts.length,
    activeDefaults: 0,
  };
}

function projectFbr(raw: Record<string, unknown>) {
  const returns = (raw.tax_returns as Record<string, unknown>[]) ?? [];
  const latest = returns[0];
  return {
    taxpayerType: 'individual',
    filingStatus: 'compliant',
    lastReturnPeriod: latest ? `${latest.tax_year}-06` : null,
    declaredAnnualIncome: Number(latest?.gross_income ?? 0),
    taxPaid: Number(latest?.tax_paid ?? 0),
  };
}

function projectWallet(raw: Record<string, unknown>) {
  return {
    wallets: (raw.wallets as Record<string, unknown>[]) ?? [],
  };
}

function projectTelco(raw: Record<string, unknown>) {
  return {
    connections: raw.connections ?? [],
    tenureMonths: 36,
    avgBillPaymentOnTimeRate12m: 0.95,
  };
}

function projectUtility(raw: Record<string, unknown>) {
  return {
    connections: raw.utility_accounts ?? [],
  };
}

function projectInvestment(raw: Record<string, unknown>) {
  const accounts = (raw.investment_accounts as Record<string, unknown>[]) ?? [];
  return {
    totalPortfolioValue: accounts.reduce(
      (s, a) => s + Number(a.portfolio_value ?? 0),
      0,
    ),
    investment_accounts: accounts,
  };
}

function projectEcommerce(raw: Record<string, unknown>) {
  const stores = (raw.stores as Record<string, unknown>[]) ?? [];
  // Collect every order across stores (nested in the export response).
  const orders: Record<string, unknown>[] = [];
  for (const s of stores) {
    const storeOrders = (s.orders as Record<string, unknown>[]) ?? [];
    orders.push(...storeOrders);
  }

  const now = Date.now();
  const DAY = 86_400_000;
  const recent = orders.filter((o) => {
    const d = new Date(String(o.order_date ?? '')).getTime();
    return Number.isFinite(d) && now - d <= 90 * DAY;
  });
  const gmvLast90d = recent.reduce(
    (sum, o) => sum + Number(o.total_amount ?? 0),
    0,
  );

  const refunded = orders.filter((o) =>
    /refund|cancel/i.test(String(o.order_status ?? '')),
  ).length;
  const refundRate = orders.length ? refunded / orders.length : 0;

  const failed = orders.filter((o) =>
    /fail|declin|reject/i.test(String(o.order_status ?? '')),
  ).length;
  const paymentSuccessRate = orders.length
    ? (orders.length - failed) / orders.length
    : 0;

  return {
    merchant: raw.identity ?? {},
    stores,
    orders,
    gmvLast90d,
    refundRate,
    paymentSuccessRate,
  };
}
