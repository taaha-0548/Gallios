// apps/gallio-web/hooks/useConsent.test.tsx
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { useConsent } from './useConsent';
import * as consentsLib from '@/lib/consents';

function wrapper({ children }: { children: React.ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

describe('useConsent', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('polls every 4000ms while status is pending', async () => {
    const getConsentSpy = vi.spyOn(consentsLib, 'getConsent').mockResolvedValue({
      consentId: 'cns-1',
      customerId: '42101-1234567-1',
      institutionId: 'hbl',
      domain: 'banking',
      useCase: 'car_loan',
      scopes: [],
      purpose: 'credit_assessment',
      status: 'pending',
      pendingExpiresAt: new Date(Date.now() + 60_000).toISOString(),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      hasLiveReceipt: false,
      authorizeUrl: 'http://localhost:3001/consent/authorize?consentId=cns-1',
    });

    renderHook(() => useConsent('token', 'cns-1'), { wrapper });

    await vi.waitFor(() => expect(getConsentSpy).toHaveBeenCalledTimes(1));
    await vi.advanceTimersByTimeAsync(4000);
    await vi.waitFor(() => expect(getConsentSpy).toHaveBeenCalledTimes(2));
  });

  it('stops polling once status is granted', async () => {
    const getConsentSpy = vi.spyOn(consentsLib, 'getConsent').mockResolvedValue({
      consentId: 'cns-1',
      customerId: '42101-1234567-1',
      institutionId: 'hbl',
      domain: 'banking',
      useCase: 'car_loan',
      scopes: [],
      purpose: 'credit_assessment',
      status: 'granted',
      pendingExpiresAt: new Date(Date.now() + 60_000).toISOString(),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      hasLiveReceipt: true,
      authorizeUrl: null,
    });

    renderHook(() => useConsent('token', 'cns-1'), { wrapper });

    await vi.waitFor(() => expect(getConsentSpy).toHaveBeenCalledTimes(1));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(getConsentSpy).toHaveBeenCalledTimes(1);
  });
});
