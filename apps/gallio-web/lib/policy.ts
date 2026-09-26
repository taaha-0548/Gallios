// apps/gallio-web/lib/policy.ts
//
// Single source of truth for every cutoff, limit and constant the UI draws
// as a line, band or threshold label (brief §10 — "no magic numbers in
// components"). Values here mirror apps/ai-core/app/scoring/*.py; if a
// number changes on the backend, it must change here and nowhere else in
// gallio-web.
//
// Two distinct 40%-ish numbers show up in this domain and must not be
// confused:
//   1. SBP_DBR_GUIDANCE_LIMIT (0.40) — the affordability/counter-offer
//      target shown on the DbrBar chart and PolicyCheckTable ("Debt burden
//      ≤ 40% of net income (SBP)"), used to size a *recommended* amount.
//   2. Each product's own hard-stop DTI in SCORE_BANDS_BY_USE_CASE — the
//      ratio at which the model automatically declines, which is higher
//      than 40% for every product (0.50–0.65) because it is a hard ceiling,
//      not a recommendation target. A case can be within the model's
//      hard-stop and still be *referred* for exceeding the 40% guidance.

export type UseCaseKey = 'bnpl' | 'car_loan' | 'home_loan' | 'sme_lending';

export type ScoreBandKey = 'high_risk' | 'medium_risk' | 'low_risk';

export interface ScoreBand {
  key: ScoreBandKey;
  label: string;
  min: number;
  max: number;
}

// creditScore / smeCreditScore range every agent normalises onto (see each
// agent's own docstring: "Output: creditScore (300-900)").
export const SCORE_MIN = 300;
export const SCORE_MAX = 900;

// Identical across all four agents today (bnpl_agent.py, car_loan_agent.py,
// home_loan_agent.py all branch on `>= 700` / `>= 560`). If a future agent
// uses different cutoffs, move this into a per-use-case map rather than
// special-casing it inline in a component.
export const SCORE_CUTOFF_LOW_RISK = 700; // >= this → low_risk (Approve)
export const SCORE_CUTOFF_MEDIUM_RISK = 560; // >= this → medium_risk (Refer); below → high_risk (Decline)

export const SCORE_BANDS: ScoreBand[] = [
  { key: 'high_risk', label: 'Decline zone', min: SCORE_MIN, max: SCORE_CUTOFF_MEDIUM_RISK - 1 },
  { key: 'medium_risk', label: 'Refer zone', min: SCORE_CUTOFF_MEDIUM_RISK, max: SCORE_CUTOFF_LOW_RISK - 1 },
  { key: 'low_risk', label: 'Approve zone', min: SCORE_CUTOFF_LOW_RISK, max: SCORE_MAX },
];

export function getScoreBand(score: number): ScoreBand {
  return SCORE_BANDS.find((b) => score >= b.min && score <= b.max) ?? SCORE_BANDS[0];
}

// SBP debt-burden guidance used for the affordability chart and counter-offer
// sizing — see the module comment above for how this differs from each
// product's hard-stop DTI below.
export const SBP_DBR_GUIDANCE_LIMIT = 0.4;

// Each product's own hard-stop thresholds (apps/ai-core/app/scoring/*.py
// HARD_STOP_* constants). `dbrHardStop` is undefined for sme_lending, which
// hard-stops on debt-to-equity instead of a personal DTI ratio.
export const HARD_STOPS: Record<
  UseCaseKey,
  { dbrHardStop?: number; ltvHardStop?: number; debtToEquityHardStop?: number }
> = {
  bnpl: { dbrHardStop: 0.65 },
  car_loan: { dbrHardStop: 0.55, ltvHardStop: 0.9 },
  home_loan: { dbrHardStop: 0.5, ltvHardStop: 0.85 },
  sme_lending: { debtToEquityHardStop: 3.0 },
};

// Fee figures below are illustrative placeholders, NOT sourced from the
// backend (grep confirms apps/ai-core and apps/platform-core compute no fee
// or FED today) or from ABL's real schedule of charges, which this redesign
// does not yet have. Do not present these as real ABL figures in a hackathon
// demo without replacing them — see REDESIGN_NOTES.md "Open questions".
export const PLACEHOLDER_PROCESSING_FEE_RATE = 0.01; // 1% of disbursed amount
export const PLACEHOLDER_FED_RATE = 0.16; // 16% FED on the processing fee, per the brief's own example copy

export function estimateNetDisbursement(amountPKR: number): {
  processingFee: number;
  fed: number;
  netDisbursement: number;
} {
  const processingFee = Math.round(amountPKR * PLACEHOLDER_PROCESSING_FEE_RATE);
  const fed = Math.round(processingFee * PLACEHOLDER_FED_RATE);
  return { processingFee, fed, netDisbursement: amountPKR - processingFee - fed };
}
