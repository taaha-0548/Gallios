// apps/gallio-web/components/case/LiveScoringPanel.tsx — runs real scoring for
// the open case against platform-core (lib/liveScoring.ts), end to end:
// find or request a bank consent, wait for the customer to authorize it on
// the (stub) bank page, then score and show the real result. Only rendered
// when NEXT_PUBLIC_DATA_SOURCE=live; the rest of the case stays mock because
// no backend endpoint stores or lists applications (lib/dataSource.ts).
'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, ExternalLink } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Callout } from '@/components/Callout';
import { Group } from '@/components/Surface';
import { Spinner } from '@/components/Spinner';
import { fetchJwtToken } from '@/lib/api';
import { isMockMode } from '@/lib/mockBackend';
import { getFlagMeta, getRiskSegmentLabel } from '@/lib/labels';
import {
  LIVE_USE_CASES,
  getLiveCustomerId,
  lookupBankConsent,
  requestBankConsent,
  runLiveScoring,
  type LiveConsentState,
  type LiveScoringResult,
} from '@/lib/liveScoring';
import type { ConsentDisplayState } from '@/lib/consents';
import type { BackendUseCase, CaseDetail } from '@/lib/types/case';

const CONSENT_STATE_LABEL: Record<ConsentDisplayState, string> = {
  not_connected: 'No consent requested yet',
  pending: 'Waiting for the customer to authorize',
  pending_expired: 'Request expired. Send a new one',
  granted: 'Granted',
  // The backend's access receipt is single-use as well as time-limited, so each scoring run spends it.
  receipt_expired: 'Already used or expired. Request a new consent to score again',
  denied: 'Denied by the customer',
  revoked: 'Revoked',
};

const MIN_RUN_MS = 2400;

function maskId(id: string): string {
  return id.length > 6 ? `${id.slice(0, 5)}-•••••••-${id.slice(-1)}` : id;
}

export function LiveScoringPanel({
  caseDetail,
  onApply,
  onScoringChange,
}: {
  caseDetail: CaseDetail;
  onApply: (result: LiveScoringResult) => void;
  /** True while a scoring run is in flight, so the decision path can show it working. */
  onScoringChange?: (scoring: boolean) => void;
}) {
  const { customerId, isOverride } = getLiveCustomerId(caseDetail);
  const [useCase, setUseCase] = useState<BackendUseCase>(caseDetail.backendUseCase ?? 'car_loan');
  const [partnerToken, setPartnerToken] = useState<string | null>(null);
  const [consent, setConsent] = useState<LiveConsentState | null>(null);
  const [busy, setBusy] = useState<'requesting' | 'scoring' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<LiveScoringResult | null>(null);
  const resultRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetchJwtToken()
      .then(setPartnerToken)
      .catch(() => setError('Cannot reach platform-core. Check that the backend is running and NEXT_PUBLIC_PLATFORM_CORE_URL is correct.'));
  }, []);

  const refreshConsent = useCallback(async () => {
    if (!partnerToken) return;
    try {
      setConsent(await lookupBankConsent(partnerToken, customerId));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not look up the consent.');
    }
  }, [partnerToken, customerId]);

  useEffect(() => {
    void refreshConsent();
  }, [refreshConsent]);

  // Poll while the customer is still authorizing on the bank page.
  useEffect(() => {
    if (consent?.state !== 'pending') return;
    const timer = setInterval(() => void refreshConsent(), isMockMode() ? 1000 : 4000);
    return () => clearInterval(timer);
  }, [consent?.state, refreshConsent]);

  async function handleRequestConsent() {
    if (!partnerToken) return;
    setError(null);
    setBusy('requesting');
    try {
      await requestBankConsent(partnerToken, customerId, useCase);
      await refreshConsent();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not request the consent.');
    } finally {
      setBusy(null);
    }
  }

  async function handleRun() {
    if (!consent?.consent) return;
    setError(null);
    setBusy('scoring');
    onScoringChange?.(true);
    // Keep the path animation up long enough to read, even when the backend answers quickly.
    const minimum = new Promise((resolve) => setTimeout(resolve, MIN_RUN_MS));
    try {
      const scored = await runLiveScoring(caseDetail, useCase, consent.consent.consentId);
      await minimum;
      setResult(scored);
      onApply(scored);
      requestAnimationFrame(() => resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
    } catch (e) {
      setResult(null);
      setError(e instanceof Error ? e.message : 'Scoring failed.');
    } finally {
      setBusy(null);
      onScoringChange?.(false);
      // A run spends the consent's single-use access receipt: refresh, so the panel offers a new request instead of "Granted".
      void refreshConsent();
    }
  }

  const state = consent?.state ?? 'not_connected';
  const canRequest = ['not_connected', 'pending_expired', 'receipt_expired', 'denied', 'revoked'].includes(state);
  const authorizeUrl = state === 'pending' ? consent?.consent?.authorizeUrl : null;
  const risk = result?.response.riskAssessment;

  return (
    <Group title="Live scoring">
      <div className="flex flex-col gap-4">
        <p className="text-body text-text-secondary">
          {isMockMode() ? `Scores ${maskId(customerId)} for this application.` : `Scores ${maskId(customerId)} with real consent and provider data from platform-core.`}
          {isOverride && ' This environment scores a single demo identity, because the provider databases only hold one.'}
        </p>
        {isMockMode() && (
          <p className="text-caption text-text-tertiary">Demo mode: the consent and the score are simulated in your browser. No backend is called.</p>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-body text-text-secondary">
            Use case
            <select
              value={useCase}
              onChange={(e) => setUseCase(e.target.value as BackendUseCase)}
              className="h-8 rounded-md border border-border-strong bg-surface px-2 text-body text-text"
            >
              {LIVE_USE_CASES.map((u) => (
                <option key={u.key} value={u.key}>
                  {u.label}
                </option>
              ))}
            </select>
          </label>
          <span className="text-body text-text-secondary">
            Bank consent (HBL): <span className="font-medium text-text">{CONSENT_STATE_LABEL[state]}</span>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canRequest && (
            <Button variant="secondary" size="sm" disabled={!partnerToken || busy !== null} onClick={handleRequestConsent}>
              {busy === 'requesting' && <Spinner size={12} />}
              Request bank consent
            </Button>
          )}
          {authorizeUrl && (
            <a
              href={authorizeUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 text-body font-medium text-accent-text hover:underline"
            >
              Open the bank authorization page <ExternalLink size={14} />
            </a>
          )}
          <Button size="sm" disabled={state !== 'granted' || busy !== null} onClick={handleRun}>
            {busy === 'scoring' && <Spinner size={12} />}
            Run live scoring
          </Button>
        </div>
        {authorizeUrl && (
          <p className="text-caption text-text-tertiary">The stub bank asks for a one-time code. Enter 000000 and choose Allow; this panel updates by itself.</p>
        )}

        {error && <Callout tone="danger" icon={AlertTriangle} title={error} />}

        {risk && result && (
          <div ref={resultRef} className="flex scroll-mb-6 flex-col gap-3 border-t border-border pt-4">
            <div className="grid grid-cols-2 gap-x-7 gap-y-3 sm:grid-cols-4">
              <Figure label="Credit score" value={String(risk.creditScore ?? risk.smeCreditScore ?? '-')} />
              <Figure label="Recommendation" value={getRiskSegmentLabel(risk.riskSegment)} />
              <Figure label="Debt burden" value={typeof risk.debtBurdenRatio === 'number' ? `${(risk.debtBurdenRatio * 100).toFixed(1)}%` : 'n/a'} />
              <Figure label="Suggested tenure" value={risk.recommendedLoanTenure?.replace('_', ' ') ?? '-'} />
            </div>
            {risk.flags.length > 0 && (
              <ul className="flex flex-col gap-1 text-body text-text-secondary">
                {risk.flags.map((flag) => (
                  <li key={flag}>
                    <span className="font-medium text-text">{getFlagMeta(flag).label}.</span> {getFlagMeta(flag).explanation}
                  </li>
                ))}
              </ul>
            )}
            <p className="text-body text-text-secondary">{result.response.explanation}</p>
            <p className="text-caption text-text-tertiary">
              Applied to this case: the recommendation below now uses this result. It is not saved after a reload. Correlation ID{' '}
              {result.response.correlationId}
            </p>
          </div>
        )}
      </div>
    </Group>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col">
      <span className="text-caption text-text-tertiary">{label}</span>
      <span className="text-figure-sm font-semibold tabular-nums text-text">{value}</span>
    </div>
  );
}
