// apps/gallio-web/lib/consents.test.ts
import { describe, it, expect } from 'vitest';
import { getConsentDisplayState, type ConsentView } from './consents';

function baseConsent(overrides: Partial<ConsentView>): ConsentView {
  return {
    consentId: 'cns-1',
    customerId: '42101-1234567-1',
    institutionId: 'hbl',
    domain: 'banking',
    useCase: 'car_loan',
    scopes: ['accounts.read'],
    purpose: 'credit_assessment',
    status: 'pending',
    pendingExpiresAt: new Date(Date.now() + 60_000).toISOString(),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    hasLiveReceipt: false,
    authorizeUrl: null,
    ...overrides,
  };
}

describe('getConsentDisplayState', () => {
  it('returns not_connected when there is no consent record', () => {
    expect(getConsentDisplayState(null)).toBe('not_connected');
  });

  it('returns pending for a live pending consent', () => {
    expect(getConsentDisplayState(baseConsent({ status: 'pending' }))).toBe('pending');
  });

  it('returns pending_expired for a pending consent past pendingExpiresAt', () => {
    const consent = baseConsent({
      status: 'pending',
      pendingExpiresAt: new Date(Date.now() - 1000).toISOString(),
    });
    expect(getConsentDisplayState(consent)).toBe('pending_expired');
  });

  it('returns granted for a granted consent with a live receipt', () => {
    const consent = baseConsent({ status: 'granted', hasLiveReceipt: true });
    expect(getConsentDisplayState(consent)).toBe('granted');
  });

  it('returns receipt_expired for a granted consent whose receipt has lapsed', () => {
    const consent = baseConsent({ status: 'granted', hasLiveReceipt: false });
    expect(getConsentDisplayState(consent)).toBe('receipt_expired');
  });

  it('returns denied for a denied consent', () => {
    expect(getConsentDisplayState(baseConsent({ status: 'denied' }))).toBe('denied');
  });

  it('returns revoked for a revoked consent', () => {
    expect(getConsentDisplayState(baseConsent({ status: 'revoked' }))).toBe('revoked');
  });

  it('returns pending_expired for a backend-expired consent', () => {
    expect(getConsentDisplayState(baseConsent({ status: 'expired' }))).toBe('pending_expired');
  });
});
