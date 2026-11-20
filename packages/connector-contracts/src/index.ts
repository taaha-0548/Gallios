export type DataDomainKey =
  | 'ecommerce'
  | 'utility'
  | 'telco'
  | 'investment'
  | 'banking'
  | 'wallet'
  | 'bureau'
  | 'fbr';

export type UseCaseKey = 'bnpl' | 'car_loan' | 'home_loan' | 'sme_lending';

export interface DataHolderConnection {
  domain: DataDomainKey;
  institutionId: string;
}

/**
 * Applicant-declared loan parameters — collected by the fintech directly from
 * the applicant UI and passed alongside the aggregated provider data.
 * Used by the AI Core scoring agents for DBR, EMI affordability, and LTV.
 */
export interface LoanContext {
  /** Loan amount requested by the applicant (PKR). */
  requestedAmountPKR: number;
  /** Monthly income declared by the applicant (PKR). Used for DBR when bank estimate is unavailable. */
  declaredMonthlyIncomePKR: number;
  /** Requested repayment period in months. */
  requestedTenureMonths: number;
}

export interface ScoringConsentRef {
  consentId: string;
  institutionId: string;
}

export interface ScoringRequestBody {
  customerId: string;
  dataHolderConnections: DataHolderConnection[];
  /** Required when any connection has domain=banking. */
  consents?: ScoringConsentRef[];
  /** Loan parameters declared by the applicant on the application form. */
  loanContext?: LoanContext;
  /** SME Lending only (providers.md Ch.12A) — non-provider, application-time financial documents. */
  applicantFinancials?: ApplicantFinancials;
  /** Car Loan only (providers.md Ch.12B) — non-provider, application-time vehicle/collateral data. */
  vehicleDetails?: VehicleDetails;
  /** Home Loan only (providers.md Ch.12C) — non-provider, application-time property/collateral data. */
  propertyDetails?: PropertyDetails;
}

/**
 * Non-provider, application-time data (providers.md Chapter 12). None of the 8 Open
 * Finance providers can supply this — the requesting fintech collects it directly
 * from the applicant and passes it alongside the aggregated provider data.
 */
export interface AgingBuckets {
  current: number;
  days30: number;
  days60: number;
  days90Plus: number;
}

/** SME Applicant Financial Documents (Ch.12A) — balance sheet, income statement, cash flow, AR/AP aging. */
export interface ApplicantFinancials {
  totalAssets: number;
  currentAssets: number;
  totalLiabilities: number;
  currentLiabilities: number;
  shareholderEquity: number;
  totalRevenue: number;
  netProfit: number;
  operatingCashFlow: number;
  arAging: AgingBuckets;
  apAging: AgingBuckets;
}

/** Vehicle Collateral Data (Ch.12B) — used for Car Loan's Loan-to-Value ratio. */
export interface VehicleDetails {
  vehiclePrice: number;
  make: string;
  model: string;
  yearOfManufacture: number;
  /** Odometer reading — used vehicles only. */
  mileage?: number;
  downPaymentAmount: number;
}

/** Property Collateral Data (Ch.12C) — used for Home Loan's Loan-to-Value ratio. */
export interface PropertyDetails {
  propertyValue: number;
  propertyType: 'house' | 'apartment' | 'plot';
  location: string;
  propertyArea: number;
  ownershipType: string;
}

export type ConsentDenialReason =
  | 'consent_missing'
  | 'expired'
  | 'revoked'
  | 'denied';

export interface HolderStatus {
  accountMatch: boolean;
  sharingAllowed: boolean;
  /**
   * When sharingAllowed is false: account_not_found, consent_missing,
   * expired, revoked, denied, or other holder-specific reason.
   */
  denialReason: string | null;
}

export interface ConnectorFetchRequest {
  correlationId: string;
  customerId: string;
  domain: DataDomainKey;
  institutionId: string;
  useCase: UseCaseKey;
  lookbackDays?: number;
  /** Short-lived AccessReceipt JWT. Required for domain=banking. */
  consentReceipt?: string;
}

export interface HolderFetchRequest {
  correlationId: string;
  customerId: string;
  useCase: UseCaseKey;
  lookbackDays?: number;
}

export interface HolderFetchResponse {
  holderStatus: HolderStatus;
  features: Record<string, unknown>;
}

export interface NormalizedFragment {
  schemaVersion: number;
  domain: DataDomainKey;
  institutionId: string;
  fetchedAt: string;
  holderStatus: HolderStatus;
  features: Record<string, unknown>;
}

export interface DomainInstitutionEntry {
  institutionId: string;
  holderStatus: HolderStatus;
  features: Record<string, unknown>;
}

export interface DomainAggregate {
  institutions: DomainInstitutionEntry[];
  rollup?: Record<string, unknown>;
}

export interface AggregatedData {
  schemaVersion: number;
  correlationId: string;
  useCase: UseCaseKey;
  fetchedAt: string;
  subjectContext: { customerId: string; subjectType: string };
  degraded_domains: DataDomainKey[];
  /** Applicant-declared loan parameters — passed through verbatim from the request. */
  loanContext?: LoanContext;
  /** Passed through verbatim from the request when supplied (SME Lending, Ch.12A). */
  applicantFinancials?: ApplicantFinancials;
  /** Passed through verbatim from the request when supplied (Car Loan, Ch.12B). */
  vehicleDetails?: VehicleDetails;
  /** Passed through verbatim from the request when supplied (Home Loan, Ch.12C). */
  propertyDetails?: PropertyDetails;
  [domain: string]: unknown;
}

export interface PublicScoreResponse {
  correlationId: string;
  riskAssessment: Record<string, unknown>;
  explanation: string;
  reason: string;
  /** Present when PIPELINE_MODE=crew: how the agent pipeline handled the application. */
  pipeline?: PipelineSummary;
}

export interface PipelineSummary {
  status: 'completed' | 'manual_review' | 'halted' | 'failed';
  /** OTel trace id - open in Grafana/Tempo; equals the correlationId hex when the caller sent no traceparent. */
  traceId: string | null;
  manualReviewRequired: boolean;
  manualReviewReasons: string[];
  dataQualityScore: number | null;
  complianceFlags: string[];
  /** Head of the tamper-evident audit hash chain after this application's events. */
  auditHeadHash: string | null;
}

export const DATA_DOMAIN_KEYS: DataDomainKey[] = [
  'ecommerce',
  'utility',
  'telco',
  'investment',
  'banking',
  'wallet',
  'bureau',
  'fbr',
];

export * from './registry-overrides';
