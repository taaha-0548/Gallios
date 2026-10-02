// apps/gallio-web/lib/mockBackend.ts — stand-ins for the few platform-core
// calls the UI makes (staff sign-in, partner token, consent requests), used
// when NEXT_PUBLIC_DATA_SOURCE is not "live" (the default, e.g. a Vercel
// preview) or when a live sign-in can't reach the backend at all. They exist
// so the UI/UX flow can be clicked through without a backend; nothing here is
// real authentication, and the data it returns is fake.
import { getDataSource } from './dataSource';
import type { ScoringResponse } from './api';
import type { StaffSession } from './session';
import type { CaseDetail } from './types/case';
import type { ConsentStatus, ConsentView } from './consents';

export function isMockMode(): boolean {
  return getDataSource() !== 'live';
}

export const MOCK_PARTNER_TOKEN = 'mock-partner-token';

export function mockStaffSession(): StaffSession {
  return {
    accessToken: 'mock-staff-token',
    staff: { id: 'mock-staff-aisha', displayName: 'Aisha K.', role: 'underwriter' },
  };
}

// A consent request is "authorized" a moment after it is made, standing in
// for the customer completing the bank's authorization page.
const GRANT_AFTER_MS = 1200;
const mockConsents = new Map<string, ConsentView>();

export function mockCreateConsent(input: { customerId: string; institutionId: string; domain: string; useCase: string; scopes: string[]; purpose: string }) {
  const now = new Date();
  const consentId = `mock-consent-${mockConsents.size + 1}-${now.getTime()}`;
  const expiresAt = new Date(now.getTime() + 15 * 60_000).toISOString();
  mockConsents.set(consentId, {
    consentId,
    customerId: input.customerId,
    institutionId: input.institutionId,
    domain: input.domain,
    useCase: input.useCase,
    scopes: input.scopes,
    purpose: input.purpose,
    status: 'pending',
    pendingExpiresAt: expiresAt,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
    hasLiveReceipt: false,
    authorizeUrl: null,
  });
  return { consentId, status: 'pending' as ConsentStatus, authorizeUrl: '', expiresAt };
}

export function mockGetConsent(consentId: string): ConsentView {
  const consent = mockConsents.get(consentId);
  if (!consent) throw new Error('Consent not found');
  if (consent.status === 'pending' && Date.now() - new Date(consent.createdAt).getTime() >= GRANT_AFTER_MS) {
    consent.status = 'granted';
    consent.hasLiveReceipt = true;
    consent.updatedAt = new Date().toISOString();
  }
  return { ...consent };
}

export function mockRevokeConsent(consentId: string): ConsentView {
  const consent = mockGetConsent(consentId);
  const revoked: ConsentView = { ...consent, status: 'revoked', hasLiveReceipt: false, updatedAt: new Date().toISOString() };
  mockConsents.set(consentId, revoked);
  return revoked;
}

export function mockFindLatestConsent(customerId: string, institutionId: string, domain: string): ConsentView | null {
  const matches = [...mockConsents.values()].filter(
    (c) => c.customerId === customerId && c.institutionId === institutionId && c.domain === domain,
  );
  const latest = matches[matches.length - 1];
  return latest ? mockGetConsent(latest.consentId) : null;
}

/**
 * A scoring response for mock mode. There is no model to call, so it restates
 * the case's own mock decision in the backend's response shape; the result is
 * labelled as simulated so nobody mistakes it for a real score.
 */
export function mockScoringResponse(caseDetail: CaseDetail): ScoringResponse {
  const decision = caseDetail.decision;
  const recommendation = decision?.recommendation ?? 'refer';
  const riskSegment = recommendation === 'approve' ? 'low_risk' : recommendation === 'refer' ? 'medium_risk' : 'declined';
  return {
    correlationId: `mock-${Date.now().toString(36)}`,
    riskAssessment: {
      creditScore: decision?.scoreBand.score ?? 0,
      alternativeCreditScore: null,
      cashFlowScore: null,
      incomeStabilityScore: null,
      spendingBehaviourScore: null,
      businessHealthScore: null,
      smeCreditScore: null,
      debtBurdenRatio: decision?.dbr.dbrRatio ?? 0,
      recommendedCreditLimit: decision?.recommendedAmountPKR ?? null,
      recommendedLoanTenure: decision ? `${decision.tenureMonths}_months` : null,
      riskSegment,
      flags: [],
      explainableDecisionFactors: [],
    },
    explanation: `Simulated result (demo mode, no backend called). ${decision?.summary ?? ''}`.trim(),
    reason: 'mock',
  };
}
