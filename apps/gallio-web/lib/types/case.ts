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
  source: 'SBP' | 'ABL policy';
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
  policyChecks: PolicyCheckRow[];
  dbr: DbrBreakdown;
  counterOffers: CounterOffer[];
  reasons: ReasonRow[];
  verifications: VerificationRow[];
  exposureMatches: ExposureMatch[];
  scoreBand: ScoreBandInfo;
  explanation: ExplanationBlock;
  /** Fairness note (brief §7.4 FairnessNote) — attributes never used in scoring. */
  excludedAttributes: string[];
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
