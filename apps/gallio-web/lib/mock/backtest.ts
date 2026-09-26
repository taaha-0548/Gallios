// apps/gallio-web/lib/mock/backtest.ts
//
// Runs a policy version's cutoffs over every mock case that has a real score
// (brief §7.7 champion/challenger comparison). This is real computation over
// real (if few) fixtures — not fabricated comparison numbers. The brief's
// own example copy says "Backtest on 1,100 synthetic applications"; this
// codebase has 12, and every UI surface using this module says so plainly
// rather than borrowing the brief's illustrative number.
import { MOCK_CASES } from './cases';
import { recommendationForPolicy, SBP_DBR_GUIDANCE_LIMIT, type PolicyVersion } from '@/lib/policy';

export const BACKTEST_PORTFOLIO_SIZE = MOCK_CASES.filter((c) => c.decision).length;

export interface BacktestResult {
  policy: PolicyVersion;
  approveCount: number;
  referCount: number;
  declineCount: number;
  totalCount: number;
  approvalRatePct: number;
  autoDecisionRatePct: number;
  medianDbrPct: number;
}

export function runBacktest(policy: PolicyVersion): BacktestResult {
  const scored = MOCK_CASES.filter((c) => c.decision).map((c) => ({
    score: c.decision!.scoreBand.score,
    dbrRatio: c.decision!.dbr.dbrRatio,
  }));

  let approveCount = 0;
  let referCount = 0;
  let declineCount = 0;

  for (const { score } of scored) {
    const rec = recommendationForPolicy(score, policy);
    if (rec === 'approve') approveCount += 1;
    else if (rec === 'refer') referCount += 1;
    else declineCount += 1;
  }

  const total = scored.length || 1;
  const dbrs = scored.map((s) => s.dbrRatio).sort((a, b) => a - b);
  const mid = Math.floor(dbrs.length / 2);
  const medianDbr = dbrs.length === 0 ? 0 : dbrs.length % 2 === 0 ? (dbrs[mid - 1] + dbrs[mid]) / 2 : dbrs[mid];

  return {
    policy,
    approveCount,
    referCount,
    declineCount,
    totalCount: scored.length,
    approvalRatePct: Math.round((approveCount / total) * 1000) / 10,
    autoDecisionRatePct: Math.round(((approveCount + declineCount) / total) * 1000) / 10,
    medianDbrPct: Math.round(medianDbr * 1000) / 10,
  };
}

export function policyGuidanceLimitPct(policy: PolicyVersion): number {
  return policy.dbrGuidanceLimit * 100 || SBP_DBR_GUIDANCE_LIMIT * 100;
}
