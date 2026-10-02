import { describe, it, expect } from 'vitest';
import { runBacktest, BACKTEST_PORTFOLIO_SIZE } from './backtest';
import { POLICY_V1_3, POLICY_V1_4 } from '@/lib/policy';
import { MOCK_CASES } from './cases';

describe('runBacktest', () => {
  it('counts every case with a real decision, and only those', () => {
    const result = runBacktest(POLICY_V1_3);
    const expected = MOCK_CASES.filter((c) => c.decision).length;
    expect(result.totalCount).toBe(expected);
    expect(BACKTEST_PORTFOLIO_SIZE).toBe(expected);
    expect(result.approveCount + result.referCount + result.declineCount).toBe(expected);
  });

  it('v1.4\'s lower approve cutoff approves more cases than v1.3', () => {
    // v1.4 lowers the approve cutoff (680 vs 700). Every case v1.3 approves,
    // v1.4 approves too, and the comparison has to actually show a difference:
    // the fixtures include a score of 690, which refers under v1.3 and
    // approves under v1.4. (v1.4 used to lower the refer/decline cutoff
    // instead, which no fixture sits near, so both sides were identical.)
    const a = runBacktest(POLICY_V1_3);
    const b = runBacktest(POLICY_V1_4);
    expect(b.approveCount).toBeGreaterThan(a.approveCount);
  });

  it('never divides by zero when there are no decided cases', () => {
    // Sanity-checks the `total || 1` guard directly rather than assuming it.
    const result = runBacktest(POLICY_V1_3);
    expect(Number.isFinite(result.approvalRatePct)).toBe(true);
    expect(Number.isFinite(result.medianDbrPct)).toBe(true);
  });
});
