// apps/gallio-web/lib/mock/generators.ts
// Deterministic bulk-data generators for the "boring" parts of a mock case —
// the parts that need to look like real bank/bureau data but whose exact
// values don't carry the scenario's story (that part is hand-authored per
// case in lib/mock/cases.ts). Seeded so a given case renders identically
// every time.
import { hashSeed, mulberry32 } from './rng';
import type { BureauFacility, CashFlowMonth, DailyBalancePoint, PaymentHistoryMark } from '@/lib/types/case';

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Last N months ending at 2026-09 (the demo's "today"), oldest first. */
function lastMonths(n: number): string {
  const months: string[] = [];
  let m = 9; // September
  let y = 2026;
  for (let i = 0; i < n; i++) {
    months.unshift(`${MONTH_NAMES[m - 1]} ${y}`);
    m -= 1;
    if (m === 0) {
      m = 12;
      y -= 1;
    }
  }
  return months.join('|');
}

export function generateCashFlow(
  seed: string,
  avgMonthlyInflowPKR: number,
  avgMonthlyOutflowPKR: number,
  months = 6,
  salaryEmployer?: string,
): CashFlowMonth[] {
  const rand = mulberry32(hashSeed(seed + ':cashflow'));
  const labels = lastMonths(months).split('|');
  return labels.map((label, i) => {
    const jitter = (rand() - 0.5) * 0.15;
    const moneyIn = Math.round(avgMonthlyInflowPKR * (1 + jitter));
    const moneyOut = Math.round(avgMonthlyOutflowPKR * (1 + (rand() - 0.5) * 0.15));
    const [monthName, year] = label.split(' ');
    const monthIdx = MONTH_NAMES.indexOf(monthName) + 1;
    return {
      month: `${year}-${String(monthIdx).padStart(2, '0')}`,
      moneyInPKR: moneyIn,
      moneyOutPKR: moneyOut,
      ...(salaryEmployer
        ? { salaryCredit: { amountPKR: Math.round(avgMonthlyInflowPKR * 0.85), date: `${year}-${String(monthIdx).padStart(2, '0')}-01`, employer: salaryEmployer } }
        : {}),
    };
  });
}

export function generateDailyBalance(seed: string, avgBalancePKR: number, days = 90): DailyBalancePoint[] {
  const rand = mulberry32(hashSeed(seed + ':balance'));
  const points: DailyBalancePoint[] = [];
  let balance = avgBalancePKR;
  const start = new Date('2026-07-01T00:00:00Z');
  for (let i = 0; i < days; i++) {
    balance = Math.max(0, balance + (rand() - 0.48) * avgBalancePKR * 0.06);
    const d = new Date(start);
    d.setUTCDate(start.getUTCDate() + i);
    points.push({ date: d.toISOString().slice(0, 10), balancePKR: Math.round(balance) });
  }
  return points;
}

/**
 * 24 entries, oldest first (brief §7.4). `overdueMonthsAgo` (0 = most
 * recent) marks specific months as late/default for a facility whose story
 * requires it; every other month is "ontime".
 */
export function generatePaymentHistory(
  seed: string,
  options: { overdueMonthsAgo?: number[]; defaultMonthsAgo?: number[]; noDataBefore?: number } = {},
): PaymentHistoryMark[] {
  const history: PaymentHistoryMark[] = new Array(24).fill('ontime');
  for (let i = 0; i < 24; i++) {
    const monthsAgo = 23 - i;
    if (options.noDataBefore !== undefined && monthsAgo > options.noDataBefore) {
      history[i] = 'no_data';
    }
  }
  for (const m of options.overdueMonthsAgo ?? []) {
    const idx = 23 - m;
    if (idx >= 0 && idx < 24) history[idx] = 'late';
  }
  for (const m of options.defaultMonthsAgo ?? []) {
    const idx = 23 - m;
    if (idx >= 0 && idx < 24) history[idx] = 'default';
  }
  return history;
}

export function facility(overrides: Partial<BureauFacility> & Pick<BureauFacility, 'lenderName' | 'type' | 'outstandingPKR'>): BureauFacility {
  return {
    secured: false,
    limitPKR: null,
    monthlyInstalmentPKR: null,
    status: 'current',
    paymentHistory24m: generatePaymentHistory(overrides.lenderName),
    ...overrides,
  };
}
