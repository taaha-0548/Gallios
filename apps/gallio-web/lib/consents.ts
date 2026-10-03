// apps/gallio-web/lib/consents.ts
import { getStaffSession } from './session';
import { fetchJwtToken } from './api';
import { isMockMode, mockCreateConsent, mockFindLatestConsent, mockGetConsent, mockRevokeConsent } from './mockBackend';

export type ConsentStatus = 'pending' | 'granted' | 'denied' | 'expired' | 'revoked';

export interface ConsentView {
  consentId: string;
  customerId: string;
  institutionId: string;
  domain: string;
  useCase: string;
  scopes: string[];
  purpose: string;
  status: ConsentStatus;
  pendingExpiresAt: string;
  createdAt: string;
  updatedAt: string;
  hasLiveReceipt: boolean;
  authorizeUrl: string | null;
}

export type ConsentDisplayState =
  | 'not_connected'
  | 'pending'
  | 'pending_expired'
  | 'granted'
  | 'receipt_expired'
  | 'denied'
  | 'revoked';

export function getConsentDisplayState(consent: ConsentView | null): ConsentDisplayState {
  if (!consent) return 'not_connected';

  if (consent.status === 'pending') {
    return new Date(consent.pendingExpiresAt) < new Date() ? 'pending_expired' : 'pending';
  }
  if (consent.status === 'expired') return 'pending_expired';
  if (consent.status === 'denied') return 'denied';
  if (consent.status === 'revoked') return 'revoked';
  if (consent.status === 'granted') {
    return consent.hasLiveReceipt ? 'granted' : 'receipt_expired';
  }
  return 'not_connected';
}

const PLATFORM_CORE_BASE_URL = process.env.NEXT_PUBLIC_PLATFORM_CORE_URL || 'http://localhost:3000';

function authHeaders(partnerToken: string): HeadersInit {
  const session = getStaffSession();
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${partnerToken}`,
    ...(session ? { 'x-staff-token': session.accessToken } : {}),
  };
}

// The partner JWT is fetched once when the case page mounts and cached in React state for as
// long as that tab stays open, with no refresh timer — but it expires after 1h. A tab left open
// longer than that gets a 401 on every consent action with no way to recover short of a reload.
// Retrying once with a freshly-fetched token covers that case transparently; if the retry also
// 401s (e.g. the staff session itself expired), the caller's normal error handling takes over.
async function fetchWithAuthRetry(
  url: string,
  init: RequestInit,
  partnerToken: string,
): Promise<Response> {
  let response = await fetch(url, { ...init, headers: authHeaders(partnerToken) });
  if (response.status === 401) {
    const freshToken = await fetchJwtToken().catch(() => null);
    if (freshToken) {
      response = await fetch(url, { ...init, headers: authHeaders(freshToken) });
    }
  }
  return response;
}

export async function createConsent(
  partnerToken: string,
  input: {
    customerId: string;
    institutionId: string;
    domain: 'banking';
    useCase: string;
    scopes: string[];
    purpose: string;
  },
): Promise<{ consentId: string; status: ConsentStatus; authorizeUrl: string; expiresAt: string }> {
  if (isMockMode()) return mockCreateConsent(input);
  const response = await fetchWithAuthRetry(
    `${PLATFORM_CORE_BASE_URL}/v1/consents`,
    { method: 'POST', body: JSON.stringify(input) },
    partnerToken,
  );
  if (!response.ok) throw new Error(`Failed to create consent (${response.status})`);
  return response.json();
}

export async function getConsent(partnerToken: string, consentId: string): Promise<ConsentView> {
  if (isMockMode()) return mockGetConsent(consentId);
  const response = await fetchWithAuthRetry(
    `${PLATFORM_CORE_BASE_URL}/v1/consents/${consentId}`,
    {},
    partnerToken,
  );
  if (!response.ok) throw new Error(`Failed to fetch consent (${response.status})`);
  return response.json();
}

export async function revokeConsent(partnerToken: string, consentId: string): Promise<ConsentView> {
  if (isMockMode()) return mockRevokeConsent(consentId);
  const response = await fetchWithAuthRetry(
    `${PLATFORM_CORE_BASE_URL}/v1/consents/${consentId}/revoke`,
    { method: 'POST' },
    partnerToken,
  );
  if (!response.ok) throw new Error(`Failed to revoke consent (${response.status})`);
  return response.json();
}

// Rediscovers an existing consentId after the frontend has lost track of it
// client-side (e.g. a page refresh clears the in-memory customerId -> consentId
// map) — without this, staff could fire a duplicate create() against the bank
// for a flow already pending or already granted.
export async function findLatestConsent(
  partnerToken: string,
  customerId: string,
  institutionId: string,
  domain: string,
): Promise<ConsentView | null> {
  if (isMockMode()) return mockFindLatestConsent(customerId, institutionId, domain);
  const params = new URLSearchParams({ customerId, institutionId, domain });
  const response = await fetchWithAuthRetry(
    `${PLATFORM_CORE_BASE_URL}/v1/consents?${params.toString()}`,
    {},
    partnerToken,
  );
  if (!response.ok) throw new Error(`Failed to look up consent (${response.status})`);
  // platform-core answers 200 with an empty body when the customer has no consent yet.
  const body = await response.text();
  return body.trim() ? (JSON.parse(body) as ConsentView) : null;
}
