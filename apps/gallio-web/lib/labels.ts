// apps/gallio-web/lib/labels.ts
//
// Single source of truth for turning backend codes into plain-language UI
// text (brief §9 — "Replace every raw code with a label through one
// dictionary"). Never inline a raw `flags[i]`, `riskSegment` or `reason`
// value in a component; always go through getFlagMeta / getRiskSegmentLabel
// / getReasonLabel below.
//
// Every code in FLAG_LABELS and REASON_LABELS was taken from the actual
// values apps/ai-core/app/scoring/*.py emits (bnpl_agent.py, car_loan_agent.py,
// home_loan_agent.py, sme_lending_agent.py) — grep the four agents for
// `flags.append(`, `_declined(`, and `"reason":` if this needs extending for
// a fifth agent later. Do not invent plausible-looking codes; only add an
// entry once you've confirmed the backend actually emits it.

export type FlagSeverity = 'hard_stop' | 'warning' | 'info';

export interface FlagMeta {
  label: string;
  severity: FlagSeverity;
  explanation: string;
}

// riskSegment → the recommendation shown to the analyst (brief §9).
export const RISK_SEGMENT_LABELS: Record<string, string> = {
  low_risk: 'Approve',
  medium_risk: 'Refer to analyst',
  high_risk: 'Decline',
  declined: 'Decline',
};

// Every flag string the four scoring agents can emit. `severity` drives the
// StatusBadge/icon a flag renders with — this is what fixes the "every flag
// renders green" bug (the old code detected severity by checking for an
// uppercase "HARD_STOP"/"DEGRADE" substring; every real flag is lowercase
// snake_case, so that check silently never matched anything).
export const FLAG_LABELS: Record<string, FlagMeta> = {
  // ── Hard stops — accompany an automatic decline; the case never reaches
  // the model for a recommendation. ──
  high_dti_hard_stop: {
    label: 'Debt burden above the policy limit',
    severity: 'hard_stop',
    explanation: 'The debt burden ratio is at or above the hard policy limit for this product.',
  },
  delinquency_90d: {
    label: '90-day delinquency on record',
    severity: 'hard_stop',
    explanation: 'The credit bureau reports a delinquency of 90 days or more within the lookback window.',
  },
  active_default: {
    label: 'Active default on record',
    severity: 'hard_stop',
    explanation: 'The credit bureau reports at least one facility currently in default.',
  },
  ltv_too_high: {
    label: 'Loan-to-value exceeds the policy limit',
    severity: 'hard_stop',
    explanation: 'The requested amount against the declared asset value is above the maximum allowed loan-to-value.',
  },
  banking_degraded: {
    label: 'Bank data unavailable, required for this product',
    severity: 'hard_stop',
    explanation: 'Banking data is mandatory for this product and could not be retrieved.',
  },
  missing_critical_domain: {
    label: 'A required data source is unavailable',
    severity: 'hard_stop',
    explanation: 'A data source this product cannot proceed without could not be retrieved.',
  },
  negative_operating_cashflow: {
    label: 'Negative operating cash flow',
    severity: 'hard_stop',
    explanation: 'The business is reporting negative operating cash flow for the period reviewed.',
  },
  imported_vehicle: {
    label: 'Imported vehicle',
    severity: 'hard_stop',
    explanation: 'The vehicle is imported; imported vehicles, new or used, are not eligible for bank auto financing.',
  },
  sbp_imported_vehicle: {
    label: 'SBP: imported vehicles not eligible',
    severity: 'hard_stop',
    explanation: 'SBP Prudential Regulations for Consumer Financing (O-7) exclude imported vehicles from bank auto financing.',
  },
  high_de_ratio: {
    label: 'Debt-to-equity exceeds the policy threshold',
    severity: 'hard_stop',
    explanation: 'The business debt-to-equity ratio is above the maximum allowed for this product.',
  },

  // ── Warnings — lower the score or route to manual review, not an
  // automatic decline on their own. ──
  elevated_dti: {
    label: 'Debt burden close to the limit',
    severity: 'warning',
    explanation: 'The debt burden ratio is approaching, but has not crossed, the hard policy limit.',
  },
  high_dti: {
    label: 'Debt burden higher than typical',
    severity: 'warning',
    explanation: 'The debt burden ratio is higher than the range typically approved for this product.',
  },
  income_fbr_banking_mismatch: {
    label: 'Tax-declared income differs from bank income',
    severity: 'warning',
    explanation: 'Income declared to FBR and income implied by verified bank credits differ materially.',
  },
  fbr_non_compliant: {
    label: 'Not an active tax filer',
    severity: 'warning',
    explanation: 'FBR records show the applicant or business is not an active taxpayer.',
  },
  recent_30d_delinquency: {
    label: 'Late payment in the last 30 days',
    severity: 'warning',
    explanation: 'The credit bureau reports a payment more than 30 days late within the last month.',
  },
  high_bureau_utilization: {
    label: 'High utilization of existing credit lines',
    severity: 'warning',
    explanation: "The applicant's existing credit facilities are utilized close to their limits.",
  },
  high_director_bureau_utilization: {
    label: "Director's existing credit lines highly utilized",
    severity: 'warning',
    explanation: "A director's personal credit facilities are utilized close to their limits.",
  },
  high_ltv: {
    label: 'Loan-to-value is high',
    severity: 'warning',
    explanation: 'The requested amount against the declared asset value is high, though within policy.',
  },
  elevated_business_debt_burden: {
    label: 'Business debt burden is elevated',
    severity: 'warning',
    explanation: "The business's existing debt service relative to income is elevated.",
  },
  high_ar_overdue_concentration: {
    label: 'High concentration of overdue receivables',
    severity: 'warning',
    explanation: 'A large share of accounts receivable is overdue.',
  },
  low_asset_coverage: {
    label: 'Low asset coverage of liabilities',
    severity: 'warning',
    explanation: "The business's assets provide limited coverage of its liabilities.",
  },
  low_net_profit_margin: {
    label: 'Net profit margin is low',
    severity: 'warning',
    explanation: 'The business is operating on a thin net profit margin.',
  },
  short_business_banking_history: {
    label: 'Limited banking history for this business',
    severity: 'warning',
    explanation: 'The business account history available is shorter than preferred for this product.',
  },
  short_employment_tenure: {
    label: 'Limited employment tenure',
    severity: 'warning',
    explanation: "The applicant's current employment tenure is shorter than preferred for this product.",
  },
  low_telco_tenure: {
    label: 'Limited mobile network tenure',
    severity: 'warning',
    explanation: "The applicant's mobile connection is newer than preferred for this product.",
  },
  no_salary_credit_detected: {
    label: 'No recurring salary credit detected',
    severity: 'warning',
    explanation: 'No regular, recurring salary-like credit was found in the bank data reviewed.',
  },
  thin_credit_file: {
    label: 'Limited credit bureau history',
    severity: 'warning',
    explanation: 'The credit bureau has limited history on this applicant.',
  },
  recommend_manual_review: {
    label: 'System recommends manual review',
    severity: 'warning',
    explanation: 'The model recommends this case be reviewed by an analyst rather than auto-decided.',
  },
  recommend_manual_review_partial_data: {
    label: 'System recommends manual review, partial data available',
    severity: 'warning',
    explanation: 'Some required data sources were unavailable, so the model recommends manual review.',
  },
  bureau_data_unavailable: {
    label: 'Bureau report unavailable',
    severity: 'warning',
    explanation: 'The credit bureau report could not be retrieved for this application.',
  },

  // ── Info — a data-availability note, not on its own concerning. ──
  // Engine provenance: emitted by apps/ai-core/app/scoring/engine.py when the rules take over from the model.
  scored_by_rules_fallback: {
    label: 'Scored by the rules scorecard',
    severity: 'info',
    explanation: 'The trained model could not score this application, so the rules scorecard did.',
  },
  model_input_out_of_range: {
    label: 'Outside what the model was trained on',
    severity: 'info',
    explanation: 'An input fell outside the range the model was trained on, so the rules scorecard scored it instead.',
  },
  model_disagrees_with_rules: {
    label: 'Model and rules disagree',
    severity: 'info',
    explanation: 'The model and the rules scorecard landed two risk segments apart, so the rules scorecard decided.',
  },
  // Model input diagnostics: emitted by apps/ai-core/app/ml/inference.py diagnostic_flags().
  model_out_of_distribution: {
    label: 'Unusual applicant profile',
    severity: 'warning',
    explanation: 'This combination of inputs is unlike the loans the model was trained on, so its estimate is less certain.',
  },
  model_low_input_coverage: {
    label: 'Too few inputs for the model',
    severity: 'warning',
    explanation: 'Fewer than half of the inputs the model uses were available, so its estimate rests on limited data.',
  },
  // SBP / regulatory review flags: emitted by apps/ai-core/app/scoring/rules/*_agent.py (packages/use-case-config/sbp_limits.json).
  amount_exceeds_sbp_clean_consumer_limit: {
    label: 'Above SBP clean consumer limit',
    severity: 'warning',
    explanation: 'The amount is above the Rs 3M SBP limit on unsecured consumer credit (credit cards plus personal loans, across all banks).',
  },
  tenure_exceeds_sbp_max: {
    label: 'Tenor above SBP maximum',
    severity: 'warning',
    explanation: 'The requested tenor is longer than SBP allows for this product (auto 3 or 5 years by engine size, personal 4 years, housing 30 years).',
  },
  auto_limit_exceeds_sbp_cap: {
    label: 'Above SBP auto-finance limit',
    severity: 'warning',
    explanation: 'SBP caps auto finance at Rs 3M per borrower across all banks and DFIs.',
  },
  amount_exceeds_sbp_sme_clean_cap: {
    label: 'Above SBP SME clean-lending cap',
    severity: 'warning',
    explanation: 'SBP allows at most PKR 50M to an SME against personal guarantees alone; a larger facility needs security.',
  },
  amount_exceeds_sbp_small_enterprise_limit: {
    label: 'Above SBP small-enterprise limit',
    severity: 'warning',
    explanation: 'SBP caps exposure to a micro or small enterprise at PKR 100M; this amount is allowed only for a medium enterprise.',
  },
  amount_exceeds_sbp_sme_per_party_limit: {
    label: 'Above SBP SME per-party limit',
    severity: 'warning',
    explanation: 'The amount is above the PKR 500M SBP per-party limit for a medium enterprise.',
  },
  declared_income_below_bank_estimate: {
    label: 'Declared income lower than bank records',
    severity: 'info',
    explanation: "The applicant's declared income is lower than the income implied by verified bank credits.",
  },
  ecommerce_data_unavailable: {
    label: 'E-commerce data unavailable',
    severity: 'info',
    explanation: 'E-commerce merchant data could not be retrieved; not required for the recommendation reached.',
  },
  fbr_data_unavailable: {
    label: 'Tax data unavailable',
    severity: 'info',
    explanation: 'FBR tax data could not be retrieved; not required for the recommendation reached.',
  },
  telco_data_unavailable: {
    label: 'Telco data unavailable',
    severity: 'info',
    explanation: 'Mobile network data could not be retrieved; not required for the recommendation reached.',
  },
  wallet_data_unavailable: {
    label: 'Wallet data unavailable',
    severity: 'info',
    explanation: 'Digital wallet data could not be retrieved; not required for the recommendation reached.',
  },
  investment_data_unavailable: {
    label: 'Investment data unavailable',
    severity: 'info',
    explanation: 'Investment account data could not be retrieved; not required for the recommendation reached.',
  },

  // ── Behaviour, Shariah and strength signals raised by the scoring agents. ──
  high_p2p_transfer_velocity: {
    label: 'Wallet use dominated by person-to-person transfers',
    severity: 'warning',
    explanation: 'More than 80% of a digital wallet\'s activity is person-to-person transfers rather than merchant spending.',
  },
  high_interest_riba_exposure: {
    label: 'High use of interest-bearing credit (riba exposure)',
    severity: 'warning',
    explanation: 'Existing interest-bearing credit lines are more than 70% utilized; relevant for Shariah-compliant products.',
  },
  high_debt_to_equity: {
    label: 'Debt-to-equity is high',
    severity: 'warning',
    explanation: 'The business debt-to-equity ratio is above 1.5, though below the hard policy threshold.',
  },
  high_ap_supplier_overdue_delay: {
    label: 'Supplier payments overdue by more than 90 days',
    severity: 'warning',
    explanation: 'The business has accounts payable to suppliers that are more than 90 days overdue.',
  },
  engine_capacity_unknown: {
    label: 'Vehicle engine size needed for the tenor check',
    severity: 'info',
    explanation: 'The requested tenor is allowed only for larger engines under SBP auto rules; the engine capacity was not supplied.',
  },
  auto_loan_experience_detected: {
    label: 'Prior secured auto loan on record',
    severity: 'info',
    explanation: 'The credit bureau shows an existing or past secured auto loan.',
  },
  strong_liquid_collateral_reserve: {
    label: 'Fixed deposits held',
    severity: 'info',
    explanation: 'The applicant holds fixed deposits with the bank, a liquid reserve.',
  },
  productive_dividend_income_detected: {
    label: 'Dividend income received',
    severity: 'info',
    explanation: 'Investment records show dividend income in the last 12 months.',
  },
  stable_residency_multiple_utilities: {
    label: 'Several utility connections on record',
    severity: 'info',
    explanation: 'More than one utility connection is registered, a sign of stable residency.',
  },
  gst_taxpayer_verified: {
    label: 'Registered for sales tax',
    severity: 'info',
    explanation: 'FBR records show the business is registered for sales tax.',
  },
};

// The top-level `reason` field on a scoring response — distinct from the
// `flags[]` array above. `model_assessment` means a recommendation was
// reached normally; every other value is the specific policy rule that
// produced an automatic decline before the model ran.
export const REASON_LABELS: Record<string, string> = {
  model_assessment: 'Assessed by credit model',
  ml_model_assessment: 'Assessed by the trained model',
  rules_fallback: 'Scored by the rules scorecard because the model could not be trusted for this application',
  dbr_exceeds_hard_limit: 'Debt burden exceeds the policy limit',
  bureau_90d_delinquency: '90-day delinquency on bureau record',
  active_default_present: 'Active default on record',
  ltv_exceeds_policy: 'Loan-to-value exceeds the policy limit',
  banking_data_unavailable: 'Bank data unavailable, required for this product',
  fbr_data_unavailable: 'Tax data unavailable, required for this product',
  director_credit_active_default: 'Director has an active default on record',
  sme_fbr_non_compliant: 'Business is not an active tax filer',
  negative_operating_cash_flow: 'Negative operating cash flow',
  debt_to_equity_exceeds_threshold: 'Debt-to-equity exceeds the policy threshold',
  imported_vehicle_not_eligible: 'Imported vehicles are not eligible for bank auto financing (SBP)',
};

function humanize(code: string): string {
  return code.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
}

/**
 * Looks up a flag's display metadata. An unrecognised code (a new flag the
 * backend started emitting that this dictionary hasn't been told about yet)
 * falls back to a humanised label at "info" severity rather than crashing or
 * showing the raw code, and logs a console warning in development so it gets
 * added here instead of silently staying unmapped.
 */
export function getFlagMeta(code: string): FlagMeta {
  const meta = FLAG_LABELS[code];
  if (meta) return meta;
  if (process.env.NODE_ENV !== 'production') {
    // eslint-disable-next-line no-console
    console.warn(`[lib/labels] Unknown flag code "${code}", add it to FLAG_LABELS in lib/labels.ts.`);
  }
  return { label: humanize(code), severity: 'info', explanation: '' };
}

export function getReasonLabel(code: string): string {
  return REASON_LABELS[code] ?? humanize(code);
}

export function getRiskSegmentLabel(segment: string): string {
  return RISK_SEGMENT_LABELS[segment] ?? humanize(segment);
}

// Customer segment (brief §7.3 filter chips) — distinct from the model's
// risk segment above; same word, different concept, so kept as separate
// dictionaries rather than one that would conflate them.
export const SEGMENT_LABELS: Record<string, string> = {
  corporate: 'Corporate',
  cross_sell: 'Cross-sell',
  new_to_bank: 'New-to-bank',
  hnw: 'HNW',
};

export function getSegmentLabel(segment: string): string {
  return SEGMENT_LABELS[segment] ?? humanize(segment);
}

// Audit event type -> plain-language verb phrase (brief §7.4 Audit tab).
export const AUDIT_EVENT_LABELS: Record<string, string> = {
  application_created: 'created the application',
  consent_requested: 'requested consent',
  consent_granted: 'granted consent',
  consent_revoked: 'revoked consent',
  consent_denied: 'denied consent',
  data_fetched: 'fetched data',
  cnic_revealed: 'revealed the CNIC',
  model_run: 'ran the credit model',
  recommendation_produced: 'produced a recommendation',
  analyst_decision: 'recorded a decision',
  export: 'exported data',
};

export function getAuditEventLabel(type: string): string {
  return AUDIT_EVENT_LABELS[type] ?? humanize(type);
}
