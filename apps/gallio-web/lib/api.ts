import { MOCK_PARTNER_TOKEN, isMockMode } from './mockBackend';
import type { ProductDetails } from './types/case';

export interface ScoringResponse {
  correlationId: string;
  riskAssessment: {
    creditScore: number;
    alternativeCreditScore: number | null;
    cashFlowScore: number | null;
    incomeStabilityScore: number | null;
    spendingBehaviourScore: number | null;
    businessHealthScore: number | null;
    smeCreditScore: number | null;
    debtBurdenRatio: number;
    loanToValueRatio?: number | null;
    defaultProbability?: number;
    recommendedCreditLimit: number | null;
    recommendedLoanTenure: string | null;
    riskSegment: "low_risk" | "medium_risk" | "high_risk" | "declined";
    flags: string[];
    explainableDecisionFactors: string[];
    /** Which engine produced this score: the trained model, the rules scorecard, or the rules after the model was set aside. */
    scoringEngine?: "ml" | "rules" | "rules_fallback";
    modelVersion?: string;
    /** Why the rules took over, when they did (e.g. "input_outside_training_range:credit_utilization"). */
    engineNote?: string;
  };
  explanation: string;
  reason: string;
  /** Present when platform-core runs the agent pipeline (PIPELINE_MODE=crew). */
  pipeline?: PipelineSummary;
}

export interface PipelineSummary {
  status: "completed" | "manual_review" | "halted" | "failed";
  /** OpenTelemetry trace id - equals the correlationId without dashes when the caller sent no traceparent. */
  traceId: string | null;
  manualReviewRequired: boolean;
  manualReviewReasons: string[];
  dataQualityScore: number | null;
  complianceFlags: string[];
  auditHeadHash: string | null;
}

const PLATFORM_CORE_BASE_URL = process.env.NEXT_PUBLIC_PLATFORM_CORE_URL || "http://localhost:3000";

export async function fetchJwtToken(): Promise<string> {
  if (isMockMode()) return MOCK_PARTNER_TOKEN;
  const response = await fetch(`${PLATFORM_CORE_BASE_URL}/v1/auth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      clientId: "dev-partner",
      clientSecret: "dev-secret-change-me",
    }),
  });

  if (!response.ok) {
    throw new Error(`Failed to authenticate with Platform Core: ${response.statusText}`);
  }

  const data = await response.json();
  return data.accessToken;
}

// Meezan Ijarah gap report follow-up: applicant-declared fields plumbed through to the
// scoring endpoint for car_loan so end-to-end submission can be verified ahead of a
// separate pass deciding how/whether each one affects scoring. Shapes are intentionally
// loose (Record<string, unknown>) here — ScoringRequestDto on platform-core is the
// source of truth for validation.
export interface CarLoanExtras {
  vehicleDetails?: Record<string, unknown>;
  applicantIdentity?: Record<string, unknown>;
  employment?: Record<string, unknown>;
  acquisitionChannel?: Record<string, unknown>;
  relatedPartyDeclaration?: Record<string, unknown>;
  bankAccountInformation?: Record<string, unknown>;
  otherAssetsAndLiabilities?: Record<string, unknown>;
  references?: Record<string, unknown>[];
}

export async function executeScoring(
  token: string,
  useCase: string,
  customerId: string,
  connections: Array<{ domain: string; institutionId: string }>,
  consents?: Array<{ consentId: string; institutionId: string }>,
  loanContext?: { requestedAmountPKR: number; declaredMonthlyIncomePKR: number; requestedTenureMonths: number },
  carLoanExtras?: CarLoanExtras,
  productDetails?: ProductDetails,
): Promise<ScoringResponse> {
  const response = await fetch(`${PLATFORM_CORE_BASE_URL}/v1/scoring/${useCase.replace("_", "-")}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      customerId,
      dataHolderConnections: connections,
      ...(consents && consents.length > 0 ? { consents } : {}),
      ...(loanContext ? { loanContext } : {}),
      ...(carLoanExtras?.vehicleDetails ? { vehicleDetails: carLoanExtras.vehicleDetails } : {}),
      // What the chosen product needs (captured at intake): vehicle, property or business financials.
      ...(productDetails?.vehicleDetails ? { vehicleDetails: productDetails.vehicleDetails } : {}),
      ...(productDetails?.propertyDetails ? { propertyDetails: productDetails.propertyDetails } : {}),
      ...(productDetails?.applicantFinancials ? { applicantFinancials: productDetails.applicantFinancials } : {}),
      ...(carLoanExtras?.applicantIdentity ? { applicantIdentity: carLoanExtras.applicantIdentity } : {}),
      ...(carLoanExtras?.employment ? { employment: carLoanExtras.employment } : {}),
      ...(carLoanExtras?.acquisitionChannel ? { acquisitionChannel: carLoanExtras.acquisitionChannel } : {}),
      ...(carLoanExtras?.relatedPartyDeclaration
        ? { relatedPartyDeclaration: carLoanExtras.relatedPartyDeclaration }
        : {}),
      ...(carLoanExtras?.bankAccountInformation
        ? { bankAccountInformation: carLoanExtras.bankAccountInformation }
        : {}),
      ...(carLoanExtras?.otherAssetsAndLiabilities
        ? { otherAssetsAndLiabilities: carLoanExtras.otherAssetsAndLiabilities }
        : {}),
      ...(carLoanExtras?.references && carLoanExtras.references.length > 0
        ? { references: carLoanExtras.references }
        : {}),
    }),
  });

  if (!response.ok) {
    let message = `Scoring Request Failed (${response.status})`;
    try {
      const errJson = await response.json();
      const errObj = errJson?.error || errJson;
      const code = errObj?.code || errObj?.message;
      
      switch (code) {
        case "MISSING_REQUIRED_DOMAIN":
          message = "Missing Required Domain: The selected underwriting product requires consent for all mandatory financial domains.";
          break;
        case "DOMAIN_NOT_ALLOWED":
          message = "Domain Restriction: One or more selected data domains are not permitted for this loan product type.";
          break;
        case "INVALID_REQUEST":
          message = "Invalid Request: No financial connections or customer identity provided.";
          break;
        case "CONSENT_REQUIRED":
          message = "A connection's access expired, please reconnect and try again.";
          break;
        default:
          if (errObj?.message) message = `Backend Error: ${errObj.message}`;
          break;
      }
    } catch {
      // Fallback if not JSON
    }
    throw new Error(message);
  }

  return await response.json();
}
