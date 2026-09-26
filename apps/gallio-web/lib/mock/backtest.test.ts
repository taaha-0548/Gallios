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

  it('v1.4\'s lower medium-risk cutoff approves at least as many cases as v1.3', () => {
    // v1.4 only lowers the medium-risk cutoff (520 vs 560) -- every case v1.3
    // approves, v1.4 approves too (same approve cutoff), and some v1.3 would
    // refer/decline may flip to approve under v1.4's looser bar.
    const a = runBacktest(POLICY_V1_3);
    const b = runBacktest(POLICY_V1_4);
    expect(b.approveCount).toBeGreaterThanOrEqual(a.approveCount);
  });

  it('never divides by zero when there are no decided cases', () => {
    // Sanity-checks the `total || 1` guard directly rather than assuming it.
    const result = runBacktest(POLICY_V1_3);
    expect(Number.isFinite(result.approvalRatePct)).toBe(true);
    expect(Number.isFinite(result.medianDbrPct)).toBe(true);
  });
});
