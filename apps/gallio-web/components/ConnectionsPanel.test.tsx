// apps/gallio-web/components/ConnectionsPanel.test.tsx
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ConnectionsPanel } from './ConnectionsPanel';
import * as consentsLib from '@/lib/consents';
import type { ConsentView } from '@/lib/consents';

function wrapper({ children }: { children: React.ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

function consent(overrides: Partial<ConsentView>): ConsentView {
  return {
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
    authorizeUrl: null,
    ...overrides,
  };
}

const CONNECTIONS = [{ domain: 'banking', institutionId: 'hbl' }];

describe('ConnectionsPanel', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('shows "Not connected" and a Request Consent action when there is no consent yet', () => {
    render(
      <ConnectionsPanel
        partnerToken="token"
        customerId="42101-1234567-1"
        useCase="car_loan"
        connections={CONNECTIONS}
        consentIds={{}}
        onAllBankingGranted={() => {}}
      />,
      { wrapper },
    );
    expect(screen.getByText(/not connected/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /request consent/i })).toBeInTheDocument();
  });

  it('shows "Pending" for a pending consent', async () => {
    vi.spyOn(consentsLib, 'getConsent').mockResolvedValue(consent({ status: 'pending' }));
    render(
      <ConnectionsPanel
        partnerToken="token"
        customerId="42101-1234567-1"
        useCase="car_loan"
        connections={CONNECTIONS}
        consentIds={{ hbl: 'cns-1' }}
        onAllBankingGranted={() => {}}
      />,
      { wrapper },
    );
    expect(await screen.findByText(/pending/i)).toBeInTheDocument();
  });

  it('shows "Denied" for a denied consent', async () => {
    vi.spyOn(consentsLib, 'getConsent').mockResolvedValue(consent({ status: 'denied' }));
    render(
      <ConnectionsPanel
        partnerToken="token"
        customerId="42101-1234567-1"
        useCase="car_loan"
        connections={CONNECTIONS}
        consentIds={{ hbl: 'cns-1' }}
        onAllBankingGranted={() => {}}
      />,
      { wrapper },
    );
    expect(await screen.findByText(/denied/i)).toBeInTheDocument();
  });

  it('shows "Revoked" for a revoked consent', async () => {
    vi.spyOn(consentsLib, 'getConsent').mockResolvedValue(consent({ status: 'revoked' }));
    render(
      <ConnectionsPanel
        partnerToken="token"
        customerId="42101-1234567-1"
        useCase="car_loan"
        connections={CONNECTIONS}
        consentIds={{ hbl: 'cns-1' }}
        onAllBankingGranted={() => {}}
      />,
      { wrapper },
    );
    expect(await screen.findByText(/revoked/i)).toBeInTheDocument();
  });
});
