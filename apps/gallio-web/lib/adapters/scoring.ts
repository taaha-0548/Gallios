// apps/gallio-web/lib/adapters/scoring.ts
//
// Maps a real backend ScoringResponse (lib/api.ts) into the Decision view
// model (lib/types/case.ts). This is the one adapter that can ever run
// against live data today — only car_loan can call executeScoring for real
// (see REDESIGN_NOTES.md "no personal_finance use case exists").
//
// Honesty boundary: ScoringResponse carries a score, a risk segment, flags
// and an explanation — nothing about bank accounts, bureau facilities,
// documents, consents or an audit trail. Those fields don't exist anywhere
// in the backend's response and this adapter does not invent them. Every
// field below is either taken directly from the response, or computed from
// it plus lib/policy.ts's real constants (documented per-field); nothing is
// fabricated to make a live case "look" as complete as a mock one.

import type { ScoringResponse } from '@/lib/api';
import type {
  BackendUseCase,
  Decision,
  DbrBreakdown,
  PolicyCheckRow,
  ReasonRow,
  ScoreBandInfo,
} from '@/lib/types/case';
import { getFlagMeta, getReasonLabel, getRiskSegmentLabel } from '@/lib/labels';
import {
  HARD_STOPS,
  SBP_DBR_GUIDANCE_LIMIT,
  SCORE_CUTOFF_LOW_RISK,
  SCORE_CUTOFF_MEDIUM_RISK,
  SCORE_MAX,
  SCORE_MIN,
  estimateNetDisbursement,
  getScoreBand,
} from '@/lib/policy';

const RECOMMENDATION_BY_SEGMENT: Record<string, Decision['recommendation']> = {
  low_risk: 'approve',
  medium_risk: 'refer',
  high_risk: 'decline',
  declined: 'decline',
};

function toScoreBand(score: number): ScoreBandInfo {
  const band = getScoreBand(score);
  return {
    score,
    min: SCORE_MIN,
    max: SCORE_MAX,
    band: band.key === 'low_risk' ? 'approve' : band.key === 'medium_risk' ? 'refer' : 'decline',
    cutoffs: { declineMax: SCORE_CUTOFF_MEDIUM_RISK - 1, referMax: SCORE_CUTOFF_LOW_RISK - 1 },
  };
}

/**
 * The only PolicyCheckRow entries a live ScoringResponse can honestly
 * support: DBR against this product's hard-stop, and LTV when the response
 * carries one. Everything else in brief §7.4's PolicyCheckTable (CNIC
 * validity, age at maturity, tenure limits, purpose restrictions, minimum
 * income) needs application-form and policy-config inputs this response
 * doesn't carry — those rows are mock-only, not a live capability gap this
 * adapter can paper over.
 */
function buildPolicyChecks(response: ScoringResponse, useCase: BackendUseCase): PolicyCheckRow[] {
  const rows: PolicyCheckRow[] = [];
  const hardStops = HARD_STOPS[useCase];
  const dbr = response.riskAssessment.debtBurdenRatio;

  if (hardStops.dbrHardStop !== undefined && typeof dbr === 'number') {
    rows.push({
      rule: `Debt burden ≤ ${(hardStops.dbrHardStop * 100).toFixed(0)}% (policy hard limit)`,
      source: 'ABL policy',
      applicantValue: `${(dbr * 100).toFixed(1)}%`,
      limit: `${(hardStops.dbrHardStop * 100).toFixed(0)}%`,
      result: dbr <= hardStops.dbrHardStop ? 'pass' : 'fail',
    });
  }
  rows.push({
    rule: `Debt burden ≤ ${(SBP_DBR_GUIDANCE_LIMIT * 100).toFixed(0)}% (SBP guidance)`,
    source: 'SBP',
    applicantValue: typeof dbr === 'number' ? `${(dbr * 100).toFixed(1)}%` : 'Not available',
    limit: `${(SBP_DBR_GUIDANCE_LIMIT * 100).toFixed(0)}%`,
    result: typeof dbr !== 'number' ? 'not_applicable' : dbr <= SBP_DBR_GUIDANCE_LIMIT ? 'pass' : 'fail',
  });

  const ltv = response.riskAssessment.loanToValueRatio;
  if (hardStops.ltvHardStop !== undefined && typeof ltv === 'number') {
    rows.push({
      rule: `Loan-to-value ≤ ${(hardStops.ltvHardStop * 100).toFixed(0)}%`,
      source: 'ABL policy',
      applicantValue: `${(ltv * 100).toFixed(1)}%`,
      limit: `${(hardStops.ltvHardStop * 100).toFixed(0)}%`,
      result: ltv <= hardStops.ltvHardStop ? 'pass' : 'fail',
    });
  }

  // Failed rows first (brief §7.4).
  return rows.sort((a, b) => Number(a.result !== 'fail') - Number(b.result !== 'fail'));
}

// Flags that describe how the system scored, not the applicant: shown in the model label, kept out of the "Why" list.
const ENGINE_FLAGS = new Set(['scored_by_rules_fallback', 'model_input_out_of_range', 'model_disagrees_with_rules']);

function modelLabel(ra: ScoringResponse['riskAssessment']): string {
  switch (ra.scoringEngine) {
    case 'ml':
      return `Credit model ${ra.modelVersion ?? ''} (live)`.replace(/\s+/g, ' ');
    case 'rules_fallback':
      return 'Rules scorecard (model not used)';
    case 'rules':
      return 'Rules scorecard (live)';
    default:
      return 'Credit model (live)';
  }
}

// The trained model explains itself in sentences ("Debt burden ratio 42% raises the estimated default risk").
function modelDriverReasons(ra: ScoringResponse['riskAssessment']): ReasonRow[] {
  if (ra.scoringEngine !== 'ml') return [];
  return (ra.explainableDecisionFactors ?? []).flatMap((text, i): ReasonRow[] => {
    const hurts = /raises/.test(text);
    if (!hurts && !/lowers/.test(text)) return [];
    return [{ code: `model_driver_${i}`, label: text, direction: hurts ? 'hurts' : 'helps', impact: 2, evidence: { detail: text, source: 'Credit model' } }];
  });
}

function buildReasons(response: ScoringResponse): ReasonRow[] {
  return [...modelDriverReasons(response.riskAssessment), ...buildFlagReasons(response)];
}

function buildFlagReasons(response: ScoringResponse): ReasonRow[] {
  return response.riskAssessment.flags.filter((code) => !ENGINE_FLAGS.has(code)).map((code) => {
    const meta = getFlagMeta(code);
    return {
      code,
      label: meta.label,
      direction: meta.severity === 'hard_stop' || meta.severity === 'warning' ? 'hurts' : 'helps',
      impact: meta.severity === 'hard_stop' ? 3 : meta.severity === 'warning' ? 2 : 1,
      evidence: { detail: meta.explanation, source: 'Credit model' },
    };
  });
}

/**
 * Only the two figures a live response actually carries (declared net
 * income and the overall ratio) — not the itemised existing-instalments /
 * card-obligation / rent split the mock fixtures show, which the backend
 * doesn't return. Components must handle this partial shape (e.g. show
 * "Not available" for the fields left at 0 rather than presenting them as
 * real zeros) — see DbrBar's consumption in Phase 5.
 */
function buildDbr(response: ScoringResponse, declaredMonthlyIncomePKR: number, newInstalmentPKR: number): DbrBreakdown {
  return {
    netIncomePKR: declaredMonthlyIncomePKR,
    existingInstalmentsPKR: 0,
    cardObligationPKR: 0,
    rentPKR: 0,
    newInstalmentPKR,
    dbrRatio: response.riskAssessment.debtBurdenRatio ?? 0,
  };
}

export interface ScoringAdapterInput {
  useCase: BackendUseCase;
  declaredMonthlyIncomePKR: number;
  requestedAmountPKR: number;
  requestedTenureMonths: number;
}

export function scoringResponseToDecision(response: ScoringResponse, input: ScoringAdapterInput): Decision {
  const { riskAssessment, explanation, reason } = response;
  const score = riskAssessment.creditScore ?? riskAssessment.smeCreditScore ?? SCORE_MIN;
  const recommendedAmount = riskAssessment.recommendedCreditLimit ?? input.requestedAmountPKR;
  const { processingFee, fed, netDisbursement } = estimateNetDisbursement(recommendedAmount);
  const newInstalment = input.requestedTenureMonths > 0 ? Math.round(recommendedAmount / input.requestedTenureMonths) : 0;

  return {
    recommendation: RECOMMENDATION_BY_SEGMENT[riskAssessment.riskSegment] ?? 'refer',
    recommendedAmountPKR: recommendedAmount,
    tenureMonths: input.requestedTenureMonths,
    instalmentPKR: newInstalment,
    netDisbursementPKR: netDisbursement,
    processingFeePKR: processingFee,
    fedPKR: fed,
    summary: getRiskSegmentLabel(riskAssessment.riskSegment) === 'Decline' ? getReasonLabel(reason) : getReasonLabel(reason),
    modelVersion: modelLabel(riskAssessment),
    policyVersion: `${input.useCase} policy (live)`,
    decidedAt: null,
    decidedBy: null,
    policyChecks: buildPolicyChecks(response, input.useCase),
    dbr: buildDbr(response, input.declaredMonthlyIncomePKR, newInstalment),
    counterOffers: [],
    reasons: buildReasons(response),
    verifications: [],
    exposureMatches: [],
    scoreBand: toScoreBand(score),
    explanation: { en: explanation, ur: '', source: 'generated' },
    excludedAttributes: [
      'gender',
      'marital status',
      'title',
      "mother's maiden name",
    ],
  };
}
