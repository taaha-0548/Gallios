import { describe, it, expect } from 'vitest';
import { scoringResponseToDecision } from './scoring';
import type { ScoringResponse } from '@/lib/api';

function response(overrides: Partial<ScoringResponse['riskAssessment']> = {}, reason = 'model_assessment'): ScoringResponse {
  return {
    correlationId: 'corr-1',
    riskAssessment: {
      creditScore: 750,
      alternativeCreditScore: null,
      cashFlowScore: null,
      incomeStabilityScore: null,
      spendingBehaviourScore: null,
      businessHealthScore: null,
      smeCreditScore: null,
      debtBurdenRatio: 0.3,
      recommendedCreditLimit: 500000,
      recommendedLoanTenure: null,
      riskSegment: 'low_risk',
      flags: [],
      explainableDecisionFactors: [],
      ...overrides,
    },
    explanation: 'Test explanation.',
    reason,
  };
}

describe('scoringResponseToDecision', () => {
  it('maps low_risk to approve and bands the score correctly', () => {
    const decision = scoringResponseToDecision(response({ creditScore: 750 }), {
      useCase: 'car_loan',
      declaredMonthlyIncomePKR: 200000,
      requestedAmountPKR: 500000,
      requestedTenureMonths: 24,
    });
    expect(decision.recommendation).toBe('approve');
    expect(decision.scoreBand.band).toBe('approve');
  });

  it('maps high_risk/declined to decline', () => {
    const decision = scoringResponseToDecision(response({ creditScore: 400, riskSegment: 'declined' }), {
      useCase: 'car_loan',
      declaredMonthlyIncomePKR: 200000,
      requestedAmountPKR: 500000,
      requestedTenureMonths: 24,
    });
    expect(decision.recommendation).toBe('decline');
  });

  it('builds a real DBR policy check from the response and lib/policy.ts hard stop, not a fabricated one', () => {
    const decision = scoringResponseToDecision(response({ debtBurdenRatio: 0.6 }), {
      useCase: 'car_loan', // hard-stop DTI is 0.55 for car_loan
      declaredMonthlyIncomePKR: 200000,
      requestedAmountPKR: 500000,
      requestedTenureMonths: 24,
    });
    const dbrCheck = decision.policyChecks.find((c) => c.rule.includes('55%'));
    expect(dbrCheck?.result).toBe('fail');
  });

  it('converts every flag into a reason row via lib/labels.ts, never a raw code', () => {
    const decision = scoringResponseToDecision(response({ flags: ['high_dti_hard_stop', 'thin_credit_file'] }), {
      useCase: 'bnpl',
      declaredMonthlyIncomePKR: 100000,
      requestedAmountPKR: 200000,
      requestedTenureMonths: 12,
    });
    expect(decision.reasons).toHaveLength(2);
    expect(decision.reasons[0].label).toBe('Debt burden above the policy limit');
    expect(decision.reasons.every((r) => /^[a-z0-9_]+$/.test(r.code))).toBe(true); // code kept for reference
    expect(decision.reasons.every((r) => r.label !== r.code)).toBe(true); // but label is never the raw code
  });

  it('never leaves policyChecks empty when the response has a usable debtBurdenRatio', () => {
    const decision = scoringResponseToDecision(response(), {
      useCase: 'home_loan',
      declaredMonthlyIncomePKR: 200000,
      requestedAmountPKR: 500000,
      requestedTenureMonths: 24,
    });
    expect(decision.policyChecks.length).toBeGreaterThan(0);
  });
});
