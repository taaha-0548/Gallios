// apps/gallio-web/lib/liveScoring.ts
//
// Runs a real scoring call for a case against platform-core, using only
// endpoints that actually exist (lib/api.ts, lib/consents.ts) and the
// existing ScoringResponse -> Decision adapter. Used by the Decision tab's
// live-scoring panel when NEXT_PUBLIC_DATA_SOURCE=live.
//
// What the backend can and can't do (verified against the running stack,
// not assumed):
//   - Scoring needs a *granted, live-receipt* consent for every banking
//     institution it reads. A consent is bound to one customerId, not to a
//     use case (a bnpl-scoped consent scored a car-loan request fine).
//   - Provider holders are seeded for exactly one demo identity. A case's
//     own synthetic CNIC isn't known to them, so live mode scores against
//     NEXT_PUBLIC_LIVE_DEMO_CNIC when it is set (kept in the gitignored
//     .env.local, so the backend's demo identity is never committed to the
//     frontend), and falls back to the case's real CNIC otherwise.
import { executeScoring, fetchJwtToken, type ScoringResponse } from './api';
import {
  createConsent,
  findLatestConsent,
  getConsentDisplayState,
  type ConsentDisplayState,
  type ConsentView,
} from './consents';
import { isMockMode, mockScoringResponse } from './mockBackend';
import { INSTITUTIONS_REGISTRY, USE_CASE_REQUIREMENTS } from './registry';
import { scoringResponseToDecision } from './adapters/scoring';
import type { BackendUseCase, CaseDetail, Decision } from './types/case';

export const LIVE_BANK_INSTITUTION_ID = 'hbl';

export const LIVE_USE_CASES: { key: BackendUseCase; label: string }[] = [
  { key: 'car_loan', label: 'Car loan' },
  { key: 'bnpl', label: 'BNPL' },
  { key: 'home_loan', label: 'Home loan' },
  { key: 'sme_lending', label: 'SME lending' },
];

export function getLiveCustomerId(caseDetail: CaseDetail): { customerId: string; isOverride: boolean } {
  // A case captured at intake scores as the person it was captured for; the demo CNIC only stands in for the fixed demo cases.
  const override = caseDetail.scoringCustomerId ? undefined : process.env.NEXT_PUBLIC_LIVE_DEMO_CNIC?.trim();
  return override
    ? { customerId: override, isOverride: true }
    : { customerId: caseDetail.scoringCustomerId ?? caseDetail.applicant.cnicFull, isOverride: false };
}

/** One institution per domain the use case needs — the first registered one, same as the backend's per-domain requirement. */
export function connectionsForUseCase(useCase: BackendUseCase): Array<{ domain: string; institutionId: string }> {
  const domains = USE_CASE_REQUIREMENTS[useCase]?.domains ?? [];
  return domains.flatMap((domain) => {
    const institution =
      domain === 'banking'
        ? INSTITUTIONS_REGISTRY.find((i) => i.id === LIVE_BANK_INSTITUTION_ID)
        : INSTITUTIONS_REGISTRY.find((i) => i.domain === domain);
    return institution ? [{ domain, institutionId: institution.id }] : [];
  });
}

export interface LiveConsentState {
  consent: ConsentView | null;
  state: ConsentDisplayState;
}

export async function lookupBankConsent(partnerToken: string, customerId: string): Promise<LiveConsentState> {
  const consent = await findLatestConsent(partnerToken, customerId, LIVE_BANK_INSTITUTION_ID, 'banking');
  return { consent, state: getConsentDisplayState(consent) };
}

export async function requestBankConsent(
  partnerToken: string,
  customerId: string,
  useCase: BackendUseCase,
): Promise<{ consentId: string; authorizeUrl: string }> {
  const created = await createConsent(partnerToken, {
    customerId,
    institutionId: LIVE_BANK_INSTITUTION_ID,
    domain: 'banking',
    useCase,
    scopes: ['accounts.read', 'transactions.read'],
    purpose: 'credit_assessment',
  });
  return { consentId: created.consentId, authorizeUrl: created.authorizeUrl };
}

function declaredIncomeFor(caseDetail: CaseDetail): number {
  if (caseDetail.declaredMonthlyIncomePKR) return caseDetail.declaredMonthlyIncomePKR;           // captured at intake
  const decision = caseDetail.decision;
  const declared = decision?.verifications.find((v) => /net (monthly )?income/i.test(v.item))?.declaredNumeric;
  return declared ?? decision?.dbr.netIncomePKR ?? 0;
}

export interface LiveScoringResult {
  response: ScoringResponse;
  decision: Decision;
  customerId: string;
}

export async function runLiveScoring(
  caseDetail: CaseDetail,
  useCase: BackendUseCase,
  consentId: string,
): Promise<LiveScoringResult> {
  const { customerId } = getLiveCustomerId(caseDetail);
  const token = await fetchJwtToken();
  const declaredMonthlyIncomePKR = declaredIncomeFor(caseDetail);
  const loanContext = {
    requestedAmountPKR: caseDetail.amountPKR,
    declaredMonthlyIncomePKR,
    requestedTenureMonths: caseDetail.tenureMonths,
  };

  const response = isMockMode()
    ? mockScoringResponse(caseDetail)
    : await executeScoring(
        token,
        useCase,
        customerId,
        connectionsForUseCase(useCase),
        [{ consentId, institutionId: LIVE_BANK_INSTITUTION_ID }],
        declaredMonthlyIncomePKR > 0 ? loanContext : undefined,
        undefined,
        caseDetail.productDetails,
      );

  const decision = scoringResponseToDecision(response, {
    useCase,
    declaredMonthlyIncomePKR,
    requestedAmountPKR: caseDetail.amountPKR,
    requestedTenureMonths: caseDetail.tenureMonths,
  });
  return { response, decision, customerId };
}
