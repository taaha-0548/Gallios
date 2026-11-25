// apps/gallio-web/app/audit/[applicationId]/page.tsx
// Audit trail for one application (SPEC 6.1 "Audit trail"): every pipeline event with its
// hash, anchor transaction and a Verify button (green / amber / red).
'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, ShieldCheck } from 'lucide-react';
import { fetchJwtToken } from '@/lib/api';
import {
  EVENT_LABEL,
  fetchApplicationTrail,
  shortHash,
  verifyAuditEvent,
  type AuditEvent,
  type VerifyResult,
} from '@/lib/audit';
import { Button } from '@/components/ui/button';
import { Panel } from '@/components/Surface';
import { Spinner } from '@/components/Spinner';
import { CopyButton } from '@/components/CopyButton';
import { VerifyBadge, VerifyChecks } from '@/components/VerifyBadge';
import { StatusPill } from '@/components/StatusPill';

export default function AuditTrailPage() {
  const { applicationId } = useParams<{ applicationId: string }>();
  const [token, setToken] = useState<string | null>(null);
  const [events, setEvents] = useState<AuditEvent[] | null>(null);
  const [results, setResults] = useState<Record<string, VerifyResult>>({});
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const t = await fetchJwtToken();
        const trail = await fetchApplicationTrail(t, applicationId);
        if (!cancelled) {
          setToken(t);
          setEvents(trail);
        }
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Could not load the audit trail');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [applicationId]);

  const verify = useCallback(
    async (eventId: string) => {
      if (!token) return;
      setBusy((b) => ({ ...b, [eventId]: true }));
      try {
        const r = await verifyAuditEvent(token, eventId);
        setResults((prev) => ({ ...prev, [eventId]: r }));
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Verification failed');
      } finally {
        setBusy((b) => ({ ...b, [eventId]: false }));
      }
    },
    [token],
  );

  async function verifyAll() {
    for (const e of events ?? []) await verify(e.event_id);
  }

  const traceId = events?.[0]?.trace_id ?? null;
  const verifiedCount = Object.values(results).filter((r) => r.status === 'verified').length;
  const mismatchCount = Object.values(results).filter((r) => r.status === 'mismatch').length;

  return (
    <div className="flex flex-col gap-4">
      <header className="flex items-end justify-between border-b border-border pb-3.5">
        <div className="flex flex-col gap-1">
          <Link href="/audit" className="inline-flex items-center gap-1 text-[11.5px] text-muted hover:text-foreground">
            <ArrowLeft size={12} /> Audit ledger
          </Link>
          <h1 className="text-[17px] font-bold">Audit trail</h1>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-[11.5px]">
            <span className="flex items-center gap-1">
              <span className="text-muted">Application</span>
              <span className="font-mono">{applicationId}</span>
              <CopyButton value={applicationId} label="Copy application ID" />
            </span>
            {traceId && (
              <span className="flex items-center gap-1">
                <span className="text-muted">Trace ID</span>
                <span className="font-mono">{traceId}</span>
                <CopyButton value={traceId} label="Copy trace ID" />
              </span>
            )}
          </div>
        </div>
        <div className="flex items-center gap-3">
          {Object.keys(results).length > 0 && (
            <StatusPill
              tone={mismatchCount ? 'denied' : 'granted'}
              label={mismatchCount ? `${mismatchCount} mismatch` : `${verifiedCount}/${events?.length ?? 0} verified`}
            />
          )}
          <Button onClick={verifyAll} disabled={!events?.length || Object.values(busy).some(Boolean)}>
            <ShieldCheck size={14} /> Verify all
          </Button>
        </div>
      </header>

      {error && (
        <div role="alert" className="rounded border border-status-denied/30 bg-status-denied/10 px-4 py-2.5 text-[12.5px] text-status-denied">
          {error}
        </div>
      )}

      {!events && !error && (
        <div className="flex items-center justify-center gap-2 py-24 text-[12.5px] text-muted">
          <Spinner size={16} /> Loading audit trail...
        </div>
      )}

      {events && events.length === 0 && (
        <Panel className="px-6 py-10 text-center text-[12.5px] text-muted">
          No audit events for this application. Events are written when an application runs through the agent pipeline.
        </Panel>
      )}

      {events && events.length > 0 && (
        <ol className="flex flex-col">
          {events.map((e, i) => {
            const r = results[e.event_id];
            return (
              <li key={e.event_id} className="relative flex gap-4 pb-4">
                {/* timeline rail */}
                <div className="flex flex-col items-center">
                  <span
                    className={`mt-1 h-2.5 w-2.5 shrink-0 rounded-full ${
                      r?.status === 'mismatch' ? 'bg-status-denied' : r?.status === 'verified' ? 'bg-status-granted' : 'bg-border'
                    }`}
                  />
                  {i < events.length - 1 && <span className="w-px flex-1 bg-border" />}
                </div>
                <Panel className="flex flex-1 flex-col gap-2.5 p-4">
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex flex-col gap-0.5">
                      <span className="text-[13px] font-semibold">{EVENT_LABEL[e.event_type] ?? e.event_type}</span>
                      <span className="text-[11px] text-muted">
                        #{e.sequence} · {e.step} · {new Date(e.occurred_at).toLocaleString()}
                      </span>
                    </div>
                    <div className="flex items-center gap-3">
                      {r && <VerifyBadge result={r} />}
                      <Button size="sm" variant="outline" onClick={() => verify(e.event_id)} disabled={busy[e.event_id]}>
                        {busy[e.event_id] ? <Spinner size={12} /> : <ShieldCheck size={12} />}
                        Verify
                      </Button>
                    </div>
                  </div>
                  <dl className="grid grid-cols-[110px_1fr] gap-x-3 gap-y-1 text-[11.5px]">
                    <dt className="text-muted">Row hash</dt>
                    <dd className="flex items-center gap-1 font-mono">
                      {shortHash(e.row_hash, 16)} <CopyButton value={e.row_hash} label="Copy row hash" />
                    </dd>
                    <dt className="text-muted">Payload hash</dt>
                    <dd className="font-mono">{shortHash(e.payload_hash, 16)}</dd>
                    <dt className="text-muted">Anchor tx</dt>
                    <dd className="flex items-center gap-1 font-mono">
                      {e.anchor_tx || r?.tx_hash ? (
                        <>
                          {shortHash(r?.tx_hash ?? e.anchor_tx, 14)}
                          <CopyButton value={(r?.tx_hash ?? e.anchor_tx) as string} label="Copy transaction hash" />
                          {r?.block_number ? <span className="text-muted">block {r.block_number}</span> : null}
                        </>
                      ) : (
                        <span className="text-muted">not anchored yet</span>
                      )}
                    </dd>
                    {Object.keys(e.metadata ?? {}).length > 0 && (
                      <>
                        <dt className="text-muted">Details</dt>
                        <dd className="font-mono text-[11px] text-foreground/80">
                          {Object.entries(e.metadata)
                            .filter(([, v]) => v !== null && v !== '')
                            .map(([k, v]) => `${k}=${typeof v === 'string' && v.length > 20 ? shortHash(v, 10) : v}`)
                            .join('  ')}
                        </dd>
                      </>
                    )}
                  </dl>
                  {r && <VerifyChecks result={r} />}
                </Panel>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
