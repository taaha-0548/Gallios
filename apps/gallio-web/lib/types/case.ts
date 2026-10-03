// apps/gallio-web/lib/types/case.ts
//
// UI view-model types (brief §10). Components read only these shapes — never
// a raw ScoringResponse, ConsentView or AggregatedData. lib/adapters/ maps
// backend responses into these; lib/mock/ builds them directly for the
// hackathon demo fixtures.
//
// "Personal Finance" is ABL's real product name and is what every mock case
// below is built as. It has no backend UseCaseKey (see REDESIGN_NOTES.md
// "no personal_finance use case exists") — BackendUseCase below is only set
// on a CaseDetail when it can actually call live executeScoring (car_loan
// only, today).

import type { FlowNodeCategory, FlowNodeStatus } from '@/lib/flow/types';

export type BackendUseCase = 'bnpl' | 'car_loan' | 'home_loan' | 'sme_lending';

export type RecommendationKey = 'approve' | 'approve_with_changes' | 'refer' | 'decline';

export type CaseStatus =
  | 'new'
  | 'awaiting_consent'
  | 'scored'
  | 'referred'
  | 'decided';

export type Segment = 'corporate' | 'cross_sell' | 'new_to_bank' | 'hnw';

export interface Applicant {
  id: string;
  fullName: string;
  /** Masked display form, e.g. "42101-•••••••-1". Always use this in the UI. */
  cnicMasked: string;
  /** Real value — only ever rendered after CnicDisplay's explicit "Reveal", which logs an audit event. */
  cnicFull: string;
  dateOfBirth: string;
  /** Masked display form, e.g. "0300-••••567". */
  phoneMasked: string;
  phoneFull: string;
  email?: string;
}

export interface CaseSummary {
  id: string;
  applicantName: string;
  cnicMasked: string;
  product: string;
  segment: Segment;
  amountPKR: number;
  tenureMonths: number;
  recommendation: RecommendationKey;
  /** True once an analyst has recorded a decision; Home's attention list only shows open cases. */
  decided: boolean;
  /** A newly captured application that has not been scored yet: its recommendation is a placeholder. */
  awaitingScoring?: boolean;
  checklistProgress: { done: number; total: number };
  ageDays: number;
  assignedTo: string | null;
  createdAt: string;
  updatedAt: string;
}

export type ConsentRecordStatus = 'pending' | 'granted' | 'expired' | 'revoked' | 'denied';

export interface ConsentRecord {
  id: string;
  institutionName: string;
  institutionId: string;
  domain: string;
  status: ConsentRecordStatus;
  grantedAt: string | null;
  expiresAt: string | null;
}

export interface BankAccountSummary {
  institutionName: string;
  accountType: string;
  monthsOfHistory: number;
  avgBalancePKR: number;
  avgMonthlyInflowPKR: number;
  salaryDetected: boolean;
  consentStatus: ConsentRecordStatus;
  consentExpiresAt: string | null;
}

export interface CashFlowMonth {
  month: string; // "2026-04"
  moneyInPKR: number;
  moneyOutPKR: number;
  salaryCredit?: { amountPKR: number; date: string; employer: string };
}

export interface DailyBalancePoint {
  date: string;
  balancePKR: number;
}

export interface IncomeSource {
  source: string;
  frequency: string;
  avgAmountPKR: number;
  lastReceivedAt: string;
}

export interface BankDataSummary {
  accounts: BankAccountSummary[];
  monthlyCashFlow: CashFlowMonth[];
  dailyBalance: DailyBalancePoint[];
  incomeSources: IncomeSource[];
}

export type FacilityStatus = 'current' | 'overdue' | 'default' | 'closed';
export type PaymentHistoryMark = 'ontime' | 'late' | 'default' | 'no_data';

export interface BureauFacility {
  lenderName: string;
  type: string;
  secured: boolean;
  limitPKR: number | null;
  outstandingPKR: number;
  monthlyInstalmentPKR: number | null;
  status: FacilityStatus;
  /** 24 entries, oldest first — brief §7.4 "24 small squares coloured by status". */
  paymentHistory24m: PaymentHistoryMark[];
}

export interface BureauSummary {
  openFacilitiesCount: number;
  totalOutstandingPKR: number;
  worstDelinquency24m: string;
  enquiriesLast90d: number;
  facilities: BureauFacility[];
}

export type DocumentStatus = 'missing' | 'uploaded' | 'verified' | 'rejected';

export interface DocumentItem {
  id: string;
  name: string;
  status: DocumentStatus;
  uploadedBy?: string;
  uploadedAt?: string;
  /** True when open-finance bank data covers what this document would have shown (brief §7.4). */
  replacedByBankData?: boolean;
}

export type PolicyCheckResult = 'pass' | 'fail' | 'not_applicable';

export interface PolicyCheckRow {
  rule: string;
  /** Who owns the rule: "SBP", "Bank policy", or the data source that proves it ("DataCheck", "NADRA"). */
  source: string;
  applicantValue: string;
  limit: string;
  result: PolicyCheckResult;
}

export interface DbrBreakdown {
  netIncomePKR: number;
  existingInstalmentsPKR: number;
  cardObligationPKR: number;
  rentPKR: number;
  newInstalmentPKR: number;
  dbrRatio: number;
}

export interface CounterOffer {
  id: string;
  amountPKR: number;
  tenureMonths: number;
  instalmentPKR: number;
  resultingDbr: number;
  recommended: boolean;
}

export type ReasonDirection = 'helps' | 'hurts';

export interface ReasonRow {
  code: string;
  label: string;
  direction: ReasonDirection;
  /** Magnitude for bar length/sort — arbitrary units unless the backend supplies model points. */
  impact: number;
  evidence: { detail: string; source: string };
}

export type VerificationResult = 'match' | 'mismatch_within_tolerance' | 'mismatch' | 'undisclosed';

export interface VerificationRow {
  item: string;
  declaredFormRef: string;
  declaredValue: string;
  verifiedValue: string;
  source: string;
  result: VerificationResult;
  declaredNumeric?: number;
  verifiedNumeric?: number;
  /** One line shown under a mismatch, e.g. which card was missing from the declaration. */
  note?: string;
}

export interface ExposureMatch {
  declaredLenderName: string | null;
  bureauLenderName: string | null;
  amountPKR: number;
  /** False when a bureau facility has no matching §12 declaration ("Not declared"). */
  matched: boolean;
}

export type ScoreBandKey = 'decline' | 'refer' | 'approve';

export interface ScoreBandInfo {
  score: number;
  min: number;
  max: number;
  band: ScoreBandKey;
  cutoffs: { declineMax: number; referMax: number };
}

export interface ExplanationBlock {
  en: string;
  ur: string;
  source: 'generated' | 'template';
}

// The Decision tab's "How this recommendation was reached" path strip
// (brief: DecisionPathStrip). Reuses FlowNodeCategory/FlowNodeStatus from
// lib/flow/types.ts rather than a parallel enum — the category tile colours
// are already identical between the policy-flow canvas and this per-case
// strip. `stoppedAtIndex` on Decision (not here) marks early-stop cases
// (e.g. a Decline that never reaches the model node) — nodes after it
// render greyed with the fork attached at that node instead of the last one.
export interface DecisionPathNode {
  category: FlowNodeCategory;
  label: string;
  title: string;
  resultLine: string;
  status: FlowNodeStatus;
}

// One row of the Declared-vs-verified / Data-sources panels' consent trail.
// Distinct from ConsentRecord (per-institution grant/expiry lifecycle) —
// this is the narrower "what did we use, and on what authority" list the
// Decision tab shows, which mixes consent-receipt-backed sources,
// declaration-authorised sources (no receipt ID), and unused sources.
export interface DataSourceItem {
  name: string;
  coveragePeriod: string;
  /** Present only for consent-backed sources; absent for declaration-authorised or unused ones. */
  consentReceiptId?: string;
  consentExpiresAt?: string;
  /** Free text shown instead of a receipt id — "Authorised by application declaration §19.4", "Not part of the personal finance policy", etc. */
  authorityNote: string;
  used: boolean;
}

export interface ProvenanceItem {
  label: string;
  value: string;
  mono?: boolean;
}

export interface Decision {
  recommendation: RecommendationKey;
  recommendedAmountPKR: number;
  tenureMonths: number;
  instalmentPKR: number;
  netDisbursementPKR: number;
  processingFeePKR: number;
  fedPKR: number;
  summary: string;
  modelVersion: string;
  policyVersion: string;
  /** Null until an analyst records a decision (brief §7.4 AnalystActionPanel). */
  decidedAt: string | null;
  decidedBy: string | null;
  /** What the analyst chose once decided; drives the outcome label and dot. */
  decidedAction?: 'approve' | 'refer' | 'decline';
  /** Pricing assumption shown under Affordability, e.g. an unconfirmed rate. */
  rateNote?: string;
  policyChecks: PolicyCheckRow[];
  /** Debt burden at the requested amount/tenure. */
  dbr: DbrBreakdown;
  /** Debt burden at the recommended offer — undefined when the offer equals the request (nothing to compare). */
  dbrAtOffer?: DbrBreakdown;
  counterOffers: CounterOffer[];
  reasons: ReasonRow[];
  verifications: VerificationRow[];
  exposureMatches: ExposureMatch[];
  scoreBand: ScoreBandInfo;
  explanation: ExplanationBlock;
  /** Fairness note (brief §7.4 FairnessNote) — attributes never used in scoring. */
  excludedAttributes: string[];
  /** Undefined on cases predating this field (the original 12 mock fixtures) — DecisionPathStrip doesn't render without it, rather than fabricating a path. */
  decisionPath?: DecisionPathNode[];
  /** Index into decisionPath where the case stopped early (e.g. a hard policy fail) — later nodes render greyed and the outcome fork attaches here instead of the last node. Undefined means the path ran to completion. */
  pathStoppedAtIndex?: number;
  dataSources?: DataSourceItem[];
  provenance?: ProvenanceItem[];
  /** Confidence in the recommendation, shown in OutcomeSection's figure group. */
  confidence?: 'Low' | 'Medium' | 'High';
}

export type ChecklistItemState = 'done' | 'blocked' | 'in_progress' | 'not_started';

export interface ChecklistItem {
  key: string;
  label: string;
  state: ChecklistItemState;
  blockedReason?: string;
}

export type AuditEventType =
  | 'application_created'
  | 'consent_requested'
  | 'consent_granted'
  | 'consent_revoked'
  | 'consent_denied'
  | 'data_fetched'
  | 'cnic_revealed'
  | 'model_run'
  | 'recommendation_produced'
  | 'analyst_decision'
  | 'export';

export interface AuditEvent {
  id: string;
  type: AuditEventType;
  at: string;
  actor: string;
  detail: string;
  /** model_run only — the one place this codebase's mono/data-reference styling belongs (brief §3.2). */
  inputHash?: string;
}

/** Product-specific scoring inputs captured at intake (the shapes platform-core's ScoringRequestDto expects). */
export interface ProductDetails {
  vehicleDetails?: {
    vehiclePrice: number;
    make: string;
    model: string;
    yearOfManufacture: number;
    downPaymentAmount: number;
    vehicleUse?: 'personal' | 'commercial';
    natureOfVehicle?: 'new' | 'used_old';
  };
  propertyDetails?: {
    propertyValue: number;
    propertyType: 'house' | 'apartment' | 'plot';
    location: string;
    propertyArea: number;
    ownershipType: string;
  };
  applicantFinancials?: {
    totalAssets: number;
    currentAssets: number;
    totalLiabilities: number;
    currentLiabilities: number;
    shareholderEquity: number;
    totalRevenue: number;
    netProfit: number;
    operatingCashFlow: number;
    arAging: { current: number; days30: number; days60: number; days90Plus: number };
    apAging: { current: number; days30: number; days60: number; days90Plus: number };
  };
}

export interface CaseDetail {
  id: string;
  applicant: Applicant;
  product: string;
  segment: Segment;
  amountPKR: number;
  tenureMonths: number;
  pricing: 'Fixed' | 'Floating';
  status: CaseStatus;
  assignedTo: string | null;
  createdAt: string;
  updatedAt: string;
  backendUseCase?: BackendUseCase;
  /** Monthly income the applicant declared at intake; the live scorer sends it as the declared income. */
  declaredMonthlyIncomePKR?: number;
  /** What scoring identifies this applicant by when it is not their CNIC (a business registration number for SME lending). */
  scoringCustomerId?: string;
  /** The extra details the product needs for scoring: vehicle, property or business financials. */
  productDetails?: ProductDetails;
  checklist: ChecklistItem[];
  consents: ConsentRecord[];
  bankData: BankDataSummary | null;
  bureau: BureauSummary | null;
  documents: DocumentItem[];
  decision: Decision | null;
  audit: AuditEvent[];
  /** Data sources that were unavailable for this case (brief §8 "degraded" state). */
  degradedDomains: string[];
}
