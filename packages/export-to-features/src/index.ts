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
  } else {
    // Individuals are looked up by CNIC alone. This used to add a guessed `ntn` (the CNIC with dashes stripped) for
    // FBR; the provider requires every given identifier to match and stores an individual's NTN as the dashed CNIC,
    // so the guess made every FBR lookup 404 and the car-loan rules declined everyone as `missing_critical_domain`.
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

type Row = Record<string, unknown>;
const rows = (v: unknown): Row[] => (Array.isArray(v) ? (v as Row[]) : []);
const num = (v: unknown): number => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};
const DAY = 86_400_000;
const time = (v: unknown): number => {
  const t = new Date(String(v ?? '')).getTime();
  return Number.isFinite(t) ? t : NaN;
};
/** Whole months from a date to now (never negative). */
const monthsSince = (v: unknown): number => {
  const t = time(v);
  return Number.isFinite(t) ? Math.max(0, Math.floor((Date.now() - t) / (30.44 * DAY))) : 0;
};
const sum = (items: number[]) => items.reduce((a, b) => a + b, 0);
const round2 = (n: number) => Math.round(n * 100) / 100;

/** Average per month over the months a series actually spans (at most a year), so a short history is not diluted. */
function monthlyAverage(entries: Row[], amountKey: string, historyMonths: number): number {
  const spanMonths = Math.min(12, Math.max(1, historyMonths));
  return sum(entries.map((e) => num(e[amountKey]))) / spanMonths;
}

function projectBanking(raw: Record<string, unknown>) {
  const identity = raw.identity as Row | undefined;
  const accountRows = rows(raw.accounts);
  const loans = rows(raw.loans);
  let totalBalance = 0;
  const salaryMonths = new Set<string>();
  const salaryAmounts: number[] = [];

  const accounts = accountRows.map((a) => {
    const txs = rows(a.transactions).sort((x, y) => time(x.transaction_date) - time(y.transaction_date));
    const last = txs[txs.length - 1];
    const balance = last?.running_balance != null ? num(last.running_balance) : 0;
    totalBalance += balance;
    const history = monthsSince(a.opened_date);
    const credits = txs.filter((t) => String(t.direction ?? '').toUpperCase() === 'CREDIT');
    const debits = txs.filter((t) => String(t.direction ?? '').toUpperCase() === 'DEBIT');
    for (const t of credits) {
      if (/salary/i.test(String(t.transaction_type ?? ''))) {
        salaryMonths.add(String(t.transaction_date).slice(0, 7));
        salaryAmounts.push(num(t.amount));
      }
    }
    return {
      accountType: String(a.account_type ?? 'current').toLowerCase(),
      status: String(a.status ?? 'active').toLowerCase(),
      openedDate: a.opened_date,
      monthsOfHistory: history,
      currentBalance: balance,
      avgMonthlyInflow: round2(monthlyAverage(credits, 'amount', history)),
      avgMonthlyOutflow: round2(monthlyAverage(debits, 'amount', history)),
    };
  });

  let monthlyDebtService = 0;
  for (const l of loans) monthlyDebtService += num(l.monthly_installment);
  const salaryDetected = salaryMonths.size >= 3;
  const declaredMonthly = num(identity?.annual_income_declared) / 12;
  const verifiedSalary = salaryAmounts.length ? sum(salaryAmounts) / salaryMonths.size : 0;

  return {
    currency: 'PKR',
    lookbackDays: 365,
    customerProfile: identity
      ? {
          annualIncomeDeclared: identity.annual_income_declared,
          employmentType: identity.employment_type ?? 'salaried',
          employmentStartDate: identity.employment_start_date ?? '',
        }
      : {},
    salaryDetected,
    accounts,
    loans: loans.map((l) => ({
      loanType: l.loan_type,
      outstandingBalance: num(l.outstanding_balance),
      monthlyInstallment: num(l.monthly_installment),
      status: String(l.status ?? 'active').toLowerCase(),
    })),
    cards: raw.cards ?? [],
    fixedDeposits: rows(raw.fixed_deposits).map((d) => ({
      principalAmount: num(d.deposit_amount),
      status: String(d.status ?? '').toLowerCase(),
    })),
    // Verified salary credits are a better estimate than the declared figure when the statement shows them.
    monthlyIncomeEstimate: salaryDetected ? Math.round(verifiedSalary) : declaredMonthly,
    monthlyDebtService,
    totalBalance,
  };
}

function projectBureau(raw: Record<string, unknown>) {
  const accounts = rows(raw.credit_accounts);
  const repayments = rows(raw.repayment_history);
  const defaults = rows(raw.defaults);
  const inquiries = rows(raw.credit_inquiries);

  const totalOutstanding = sum(accounts.map((a) => num(a.outstanding_balance)));
  const open = accounts.filter((a) => !/closed|settled/i.test(String(a.account_status ?? '')));
  // Credit utilisation is a revolving-credit measure: only accounts with a limit count. With none, keep the neutral
  // 0.35 the connector always reported, so a person with no cards is neither rewarded nor penalised for it.
  const limit = sum(accounts.map((a) => num(a.credit_limit)));
  const drawn = sum(accounts.filter((a) => num(a.credit_limit) > 0).map((a) => num(a.outstanding_balance)));
  const utilizationRatio = limit > 0 ? Math.min(1.5, round2(drawn / limit)) : 0.35;

  const yearAgo = Date.now() - 365 * DAY;
  const dpd = repayments.filter((r) => time(r.installment_due_date) >= yearAgo).map((r) => num(r.days_past_due));
  const oldestOpened = Math.max(0, ...accounts.map((a) => monthsSince(a.opened_date)));

  return {
    reportDate: new Date().toISOString().slice(0, 10),
    totalOutstanding,
    utilizationRatio,
    delinquencies30d: dpd.filter((d) => d >= 30 && d < 90).length,
    delinquencies90d: dpd.filter((d) => d >= 90).length,
    maxDaysPastDue: dpd.length ? Math.max(...dpd) : 0,
    openTradelines: open.length,
    activeDefaults: defaults.filter((d) => /active|open/i.test(String(d.default_status ?? ''))).length,
    inquiriesLast90d: inquiries.filter((i) => time(i.inquiry_date) >= Date.now() - 90 * DAY).length,
    thinFile: accounts.length <= 1 && oldestOpened < 12,
  };
}

function projectFbr(raw: Record<string, unknown>) {
  const identity = raw.identity as Row | undefined;
  const returns = rows(raw.tax_returns).sort((a, b) => num(b.tax_year) - num(a.tax_year));
  const latest = returns[0];
  const isBusiness = Boolean(identity?.brn);
  const thisYear = new Date().getFullYear();
  const filedRecently = returns.some(
    (r) => /filed/i.test(String(r.return_status ?? '')) && num(r.tax_year) >= thisYear - 2,
  );
  const declared = num(latest?.gross_income);
  return {
    taxpayerType: isBusiness ? 'company' : 'individual',
    filingStatus: filedRecently ? 'compliant' : 'non_compliant',
    lastReturnPeriod: latest ? `${latest.tax_year}-06` : null,
    declaredAnnualIncome: declared,
    ...(isBusiness ? { annualTaxableSales: declared } : {}),
    taxPaid: num(latest?.tax_paid),
  };
}

function projectWallet(raw: Record<string, unknown>) {
  return {
    wallets: rows(raw.wallets).map(({ transactions, ...w }) => {
      const txs = rows(transactions);
      const history = monthsSince(w.opened_date);
      const inflow = txs.filter((t) => String(t.direction ?? '').toUpperCase() === 'CREDIT');
      const outflow = txs.filter((t) => String(t.direction ?? '').toUpperCase() === 'DEBIT');
      const avgIn = monthlyAverage(inflow, 'amount', history);
      const avgOut = monthlyAverage(outflow, 'amount', history);
      return {
        ...w,
        avgMonthlyInflow: round2(avgIn),
        avgMonthlyOutflow: round2(avgOut),
        // The provider keeps no balance history: roughly a quarter of what a month leaves behind.
        avgBalance: Math.max(0, round2((avgIn - avgOut) * 3)),
      };
    }),
  };
}

function projectTelco(raw: Record<string, unknown>) {
  const connections = rows(raw.connections).map(({ postpaid_bills, recharge_history, ...c }) => {
    const bills = rows(postpaid_bills);
    const onTime = bills.filter((b) => !/overdue|late|unpaid/i.test(String(b.bill_status ?? ''))).length;
    return {
      ...c,
      tenureMonths: monthsSince(c.activation_date),
      ...(bills.length ? { billPaymentOnTimeRate12m: round2(onTime / bills.length) } : {}),
      rechargesLast12m: rows(recharge_history).length,
    };
  });
  const rated = connections.flatMap((c) => ('billPaymentOnTimeRate12m' in c ? [c.billPaymentOnTimeRate12m as number] : []));
  return {
    connections,
    tenureMonths: connections.length ? Math.max(...connections.map((c) => c.tenureMonths)) : 0,
    // Prepaid lines have no bills, so no rate: the scorers then apply their own neutral default.
    ...(rated.length ? { billPaymentOnTimeRate12m: round2(sum(rated) / rated.length) } : {}),
  };
}

function projectUtility(raw: Record<string, unknown>) {
  return {
    connections: rows(raw.utility_accounts).map(({ monthly_bills, ...a }) => {
      const bills = rows(monthly_bills);
      const onTime = bills.filter((b) => {
        const paidOn = rows(b.bill_payments).map((p) => time(p.payment_date))[0];
        return /paid/i.test(String(b.bill_status ?? '')) && Number.isFinite(paidOn) && paidOn <= time(b.due_date);
      }).length;
      return {
        ...a,
        tenureMonths: monthsSince(a.connection_date),
        ...(bills.length
          ? {
              paymentOnTimeRate12m: round2(onTime / bills.length),
              avgMonthlyBill: round2(sum(bills.map((b) => num(b.bill_amount))) / bills.length),
            }
          : {}),
      };
    }),
  };
}

function projectInvestment(raw: Record<string, unknown>) {
  const accounts = rows(raw.investment_accounts);
  const holdings = accounts.flatMap((a) => rows(a.holdings));
  const total = sum(accounts.map((a) => num(a.portfolio_value)));
  // Listed securities and funds can be sold quickly; savings certificates are locked in.
  const illiquid = sum(
    holdings.filter((h) => /certificate/i.test(String(h.product_name ?? ''))).map((h) => num(h.current_value)),
  );
  return {
    totalPortfolioValue: total,
    liquidAssetsShare: total > 0 ? round2((total - illiquid) / total) : 0,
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
