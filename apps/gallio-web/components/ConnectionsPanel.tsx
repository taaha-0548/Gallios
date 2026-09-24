// apps/gallio-web/components/ConnectionsPanel.tsx
'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Landmark,
  ShieldCheck,
  Wallet,
  ShieldAlert,
  FileText,
  Smartphone,
  Zap,
  TrendingUp,
  ShoppingBag,
  ExternalLink,
  type LucideIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/Spinner';
import { useConsent, useCreateConsent, useLatestConsent, useRevokeConsent } from '@/hooks/useConsent';
import { getConsentDisplayState, type ConsentDisplayState } from '@/lib/consents';
import { RevokeConsentDialog } from './RevokeConsentDialog';
import { StatusPill, type StatusTone } from './StatusPill';
import { Panel, Row } from './Surface';

interface Connection {
  domain: string;
  institutionId: string;
}

// Matches lib/registry.ts's DOMAIN_CONFIGS icon choices, so a connection's
// leading icon is consistent with how the same domain is represented
// elsewhere in the app (e.g. the case page's "Required domains" panel).
const DOMAIN_ICON: Record<string, LucideIcon> = {
  banking: Landmark,
  wallet: Wallet,
  bureau: ShieldAlert,
  fbr: FileText,
  telco: Smartphone,
  utility: Zap,
  investment: TrendingUp,
  ecommerce: ShoppingBag,
};

interface ConnectionsPanelProps {
  partnerToken: string;
  customerId: string;
  useCase: string;
  connections: Connection[];
  consentIds: Record<string, string>; // institutionId -> consentId, lifted to parent so it survives re-renders
  onAllBankingGranted: (granted: boolean) => void;
  // Reports the full institutionId -> consentId map back up whenever it changes (a fresh
  // create() call, or a rediscovered consentId after a refresh) — without this, the parent's
  // copy stays permanently empty and "Run scoring" sends no consents[] entries at all, even
  // for a fully granted connection.
  onConsentIdsChange?: (consentIds: Record<string, string>) => void;
}

const STATE_LABEL: Record<ConsentDisplayState, string> = {
  not_connected: 'Not connected',
  pending: 'Pending · OTP sent',
  pending_expired: 'Expired',
  granted: 'Granted',
  receipt_expired: 'Access expired — receipt lapsed',
  denied: 'Denied',
  revoked: 'Revoked',
};

const STATE_TONE: Record<ConsentDisplayState, StatusTone> = {
  not_connected: 'neutral',
  pending: 'pending',
  pending_expired: 'expired',
  granted: 'granted',
  receipt_expired: 'expired',
  denied: 'denied',
  revoked: 'revoked',
};

function BankingRow({
  partnerToken,
  customerId,
  useCase,
  connection,
  consentId,
  onConsentIdChange,
  onDisplayStateChange,
}: {
  partnerToken: string;
  customerId: string;
  useCase: string;
  connection: Connection;
  consentId: string | undefined;
  onConsentIdChange: (institutionId: string, consentId: string) => void;
  onDisplayStateChange: (institutionId: string, state: ConsentDisplayState) => void;
}) {
  const { data: consent } = useConsent(partnerToken, consentId);
  const createConsent = useCreateConsent(partnerToken);
  const revokeConsent = useRevokeConsent(partnerToken);
  const [confirmOpen, setConfirmOpen] = useState(false);
  // authorizeUrl is on the bank origin (customer device), not returned by GET /v1/consents/:id —
  // only carried on the create response, so it's held in local state for as long as this
  // consent stays pending (staff commonly need to reopen it if the popup was blocked/closed).
  const [authorizeUrl, setAuthorizeUrl] = useState<string | null>(null);
  // Surfaces a request/revoke failure inline instead of letting it die as an unhandled promise
  // rejection in the console with zero feedback on screen (e.g. a long-open tab's cached partner
  // token expiring — createConsent/revokeConsent retry once with a refreshed token, but a second
  // failure, such as the staff session itself being expired, still needs to reach the user).
  const [actionError, setActionError] = useState<string | null>(null);

  // consentId is only known transiently (the create() response, or whatever was passed in on
  // mount) — a page refresh loses it entirely. Rediscover it from the backend rather than
  // showing "Not connected" and letting staff fire a second create() against the bank for a
  // flow that's already pending or already granted.
  const { data: latestConsent } = useLatestConsent(
    partnerToken,
    customerId,
    connection.institutionId,
    connection.domain,
    !consentId,
  );
  useEffect(() => {
    if (!consentId && latestConsent) {
      onConsentIdChange(connection.institutionId, latestConsent.consentId);
    }
  }, [consentId, latestConsent, connection.institutionId, onConsentIdChange]);

  const displayState = getConsentDisplayState(consent ?? latestConsent ?? null);
  // Falls back to the polled/rediscovered consent's own authorizeUrl once the locally-set one
  // (from this row's own create() call, if any) is gone — e.g. after a page refresh, where
  // authorizeUrl was only ever known transiently in that vanished local state.
  const effectiveAuthorizeUrl = authorizeUrl ?? consent?.authorizeUrl ?? latestConsent?.authorizeUrl ?? null;

  useEffect(() => {
    onDisplayStateChange(connection.institutionId, displayState);
  }, [connection.institutionId, displayState, onDisplayStateChange]);

  async function handleRequestConsent() {
    setActionError(null);
    try {
      const result = await createConsent.mutateAsync({
        customerId,
        institutionId: connection.institutionId,
        domain: 'banking',
        useCase,
        scopes: ['accounts.read', 'transactions.read'],
        purpose: 'credit_assessment',
      });
      onConsentIdChange(connection.institutionId, result.consentId);
      setAuthorizeUrl(result.authorizeUrl);
      window.open(result.authorizeUrl, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setActionError(
        err instanceof Error && err.message.includes('401')
          ? 'Your session has expired. Please refresh the page and sign in again.'
          : 'Could not request consent. Please try again.',
      );
    }
  }

  async function handleRevoke() {
    if (!consentId) return;
    setActionError(null);
    try {
      await revokeConsent.mutateAsync(consentId);
      setConfirmOpen(false);
    } catch (err) {
      setActionError(
        err instanceof Error && err.message.includes('401')
          ? 'Your session has expired. Please refresh the page and sign in again.'
          : 'Could not revoke consent. Please try again.',
      );
      setConfirmOpen(false);
    }
  }

  const showRequestAction = [
    'not_connected',
    'pending_expired',
    'receipt_expired',
    'denied',
    'revoked',
  ].includes(displayState);
  const showRevokeAction = displayState === 'granted';

  return (
    <>
    <Row>
      <div className="flex items-center gap-2.5">
        <Landmark size={16} className="text-muted" />
        <span className="text-[12.5px] font-medium text-foreground">{connection.institutionId.toUpperCase()}</span>
        <span className="flex items-center gap-1 rounded bg-accent/10 px-1.5 py-0.5 text-[9px] text-accent">
          <ShieldCheck size={10} />
          Consent
        </span>
      </div>
      <div className="flex items-center gap-3">
        <StatusPill tone={STATE_TONE[displayState]} label={STATE_LABEL[displayState]} />
        {displayState === 'pending' && effectiveAuthorizeUrl && (
          <a
            href={effectiveAuthorizeUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1 text-[11px] text-accent hover:underline"
          >
            <ExternalLink size={11} />
            Open OTP page
          </a>
        )}
        {showRequestAction && (
          <Button size="sm" variant="outline" onClick={handleRequestConsent} disabled={createConsent.isPending}>
            {createConsent.isPending && <Spinner size={12} />}
            {createConsent.isPending ? 'Requesting...' : 'Request Consent'}
          </Button>
        )}
        {showRevokeAction && (
          <Button size="sm" variant="ghost" onClick={() => setConfirmOpen(true)}>
            Revoke
          </Button>
        )}
      </div>
      <RevokeConsentDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        onConfirm={handleRevoke}
        isPending={revokeConsent.isPending}
      />
    </Row>
    {actionError && (
      <p className="px-3.5 pb-2 text-[11px] text-status-denied">{actionError}</p>
    )}
    </>
  );
}

export function ConnectionsPanel({
  partnerToken,
  customerId,
  useCase,
  connections,
  consentIds,
  onAllBankingGranted,
  onConsentIdsChange,
}: ConnectionsPanelProps) {
  const [localConsentIds, setLocalConsentIds] = useState(consentIds);
  const [displayStates, setDisplayStates] = useState<Record<string, ConsentDisplayState>>({});

  useEffect(() => {
    onConsentIdsChange?.(localConsentIds);
  }, [localConsentIds, onConsentIdsChange]);

  // Memoized so identity is stable across renders when `connections` itself
  // hasn't changed — plain .filter() calls would return new array references
  // every render, which would defeat useCallback below.
  const bankingConnections = useMemo(() => connections.filter((c) => c.domain === 'banking'), [connections]);
  const otherConnections = useMemo(() => connections.filter((c) => c.domain !== 'banking'), [connections]);

  const handleConsentIdChange = useCallback((institutionId: string, consentId: string) => {
    setLocalConsentIds((prev) => ({ ...prev, [institutionId]: consentId }));
  }, []);

  // Stable identity (via useCallback) is load-bearing here, not just a perf
  // nicety: this function is a dependency of BankingRow's sync-to-parent
  // effect. A fresh closure every render would make that effect re-fire on
  // every render regardless of whether displayState actually changed —
  // which triggers setDisplayStates, which re-renders this component,
  // which creates a fresh closure again: an infinite render loop.
  const handleDisplayStateChange = useCallback(
    (institutionId: string, state: ConsentDisplayState) => {
      setDisplayStates((prev) => {
        if (prev[institutionId] === state) return prev;
        const next = { ...prev, [institutionId]: state };
        const allGranted = bankingConnections.every((c) => next[c.institutionId] === 'granted');
        onAllBankingGranted(allGranted);
        return next;
      });
    },
    [bankingConnections, onAllBankingGranted],
  );

  return (
    <Panel>
      <div className="border-b border-border px-3.5 py-2.5 text-[11.5px] font-medium text-muted">
        CONNECTIONS
      </div>
      <div className="px-3.5">
        {bankingConnections.length === 0 && otherConnections.length === 0 ? (
          <p className="py-4 text-[12px] text-muted">No connections configured for this application.</p>
        ) : (
          <>
            {bankingConnections.map((connection) => (
              <BankingRow
                key={connection.institutionId}
                partnerToken={partnerToken}
                customerId={customerId}
                useCase={useCase}
                connection={connection}
                consentId={localConsentIds[connection.institutionId]}
                onConsentIdChange={handleConsentIdChange}
                onDisplayStateChange={handleDisplayStateChange}
              />
            ))}
            {otherConnections.map((connection) => {
              const Icon = DOMAIN_ICON[connection.domain] ?? ShieldAlert;
              return (
                <Row key={`${connection.domain}-${connection.institutionId}`}>
                  <div className="flex items-center gap-2.5">
                    <Icon size={16} className="text-muted" />
                    <span className="text-[12.5px] font-medium text-foreground">
                      {connection.institutionId.toUpperCase()}
                    </span>
                    <span className="rounded bg-white/5 px-1.5 py-0.5 text-[9px] text-muted">Attested</span>
                  </div>
                  {/* No consent flow exists for non-banking domains (partner-attested, not
                      consent-gated) — this is a neutral placeholder tone, not a fabricated
                      "connected" status, consistent with how not-yet-available states read
                      elsewhere (e.g. ApplicationTable's consent column). */}
                  <StatusPill tone="neutral" label="Attested" />
                </Row>
              );
            })}
          </>
        )}
      </div>
    </Panel>
  );
}
