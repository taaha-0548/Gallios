// apps/gallio-web/app/audit/page.tsx
// Ledger explorer (SPEC 6.1): chain status, tamper alerts raised on-chain by the AUDITOR,
// recent anchored Merkle batches, an on-demand tamper scan and a jump to any application's trail.
'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Link2, Radar, Search, ShieldAlert, ShieldCheck } from 'lucide-react';
import { fetchJwtToken } from '@/lib/api';
import {
  fetchLedgerBatches,
  fetchLedgerStatus,
  fetchTamperAlerts,
  runTamperScan,
  shortHash,
  type LedgerBatch,
  type LedgerScan,
  type LedgerStatus,
  type TamperAlert,
} from '@/lib/audit';
import { Button } from '@/components/ui/button';
import { Group, Panel } from '@/components/Surface';
import { Spinner } from '@/components/Spinner';
import { StatusPill } from '@/components/StatusPill';
import { CopyButton } from '@/components/CopyButton';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function Stat({ label, value, mono = true }: { label: string; value: React.ReactNode; mono?: boolean }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-[10.5px] uppercase tracking-wide text-muted">{label}</span>
      <span className={`${mono ? 'font-mono' : ''} text-[15px] font-semibold text-foreground`}>{value}</span>
    </div>
  );
}

export default function LedgerExplorerPage() {
  const router = useRouter();
  const [token, setToken] = useState<string | null>(null);
  const [status, setStatus] = useState<LedgerStatus | null>(null);
  const [batches, setBatches] = useState<LedgerBatch[]>([]);
  const [alerts, setAlerts] = useState<TamperAlert[]>([]);
  const [scan, setScan] = useState<LedgerScan | null>(null);
  const [scanning, setScanning] = useState(false);
  const [lookup, setLookup] = useState('');
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (t: string) => {
    const [s, b, a] = await Promise.all([fetchLedgerStatus(t), fetchLedgerBatches(t, 15), fetchTamperAlerts(t, 20)]);
    setStatus(s);
    setBatches(b);
    setAlerts(a);
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const t = await fetchJwtToken();
        setToken(t);
        await load(t);
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Could not load the ledger');
      }
    })();
  }, [load]);

  async function onScan() {
    if (!token) return;
    setScanning(true);
    try {
      setScan(await runTamperScan(token));
      await load(token);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Scan failed');
    } finally {
      setScanning(false);
    }
  }

  function onLookup(e: React.FormEvent) {
    e.preventDefault();
    const id = lookup.trim();
    if (UUID_RE.test(id)) router.push(`/audit/${id}`);
    else setError('Enter an application id (correlation id, UUID format).');
  }

  const chain = status?.chain;
  const raisedAlerts = alerts.filter((a) => a.status === 'raised').length;

  return (
    <div className="flex flex-col gap-5">
      <header className="flex items-end justify-between border-b border-border pb-3.5">
        <div>
          <h1 className="text-[17px] font-bold">Audit ledger</h1>
          <p className="text-[12px] text-muted">
            Tamper-evident audit trail, anchored on-chain in Merkle batches. Hashes only, no customer data.
          </p>
        </div>
        <form onSubmit={onLookup} className="flex items-center gap-2">
          <div className="flex items-center gap-1.5 rounded border border-border bg-surface px-2.5 py-1.5">
            <Search size={13} className="text-muted" />
            <input
              aria-label="Application id"
              value={lookup}
              onChange={(e) => setLookup(e.target.value)}
              placeholder="Application / correlation id"
              className="w-[290px] bg-transparent font-mono text-[11.5px] outline-none placeholder:font-sans placeholder:text-muted"
            />
          </div>
          <Button type="submit" variant="outline" size="sm">
            Open trail
          </Button>
        </form>
      </header>

      {error && (
        <div role="alert" className="rounded border border-status-denied/30 bg-status-denied/10 px-4 py-2.5 text-[12.5px] text-status-denied">
          {error}
        </div>
      )}

      {!status && !error && (
        <div className="flex items-center justify-center gap-2 py-24 text-[12.5px] text-muted">
          <Spinner size={16} /> Loading ledger...
        </div>
      )}

      {status && (
        <>
          <Panel className="flex flex-col gap-4 p-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Link2 size={15} className="text-accent" />
                <span className="text-[13px] font-semibold">Chain</span>
                {status.mode === 'off' ? (
                  <StatusPill tone="neutral" label="Ledger off (hash chain only)" />
                ) : chain?.connected ? (
                  <StatusPill tone="granted" label={`Connected · ${status.mode} mode`} />
                ) : (
                  <StatusPill tone="denied" label="Chain unreachable" />
                )}
              </div>
              <Button onClick={onScan} disabled={scanning} size="sm">
                {scanning ? <Spinner size={12} /> : <Radar size={13} />}
                Run tamper scan
              </Button>
            </div>
            <div className="grid grid-cols-6 gap-4">
              <Stat label="Block" value={chain?.block ?? '—'} />
              <Stat label="Anchored batches" value={chain?.batch_count ?? 0} />
              <Stat label="Last anchored seq" value={chain?.last_anchored_seq ?? '—'} />
              <Stat label="Awaiting anchor" value={status.unbatched_rows + status.open_batches} />
              <Stat label="Tamper alerts" value={status.tamper_alerts} />
              <Stat
                label="Scan interval"
                value={status.tamper_monitor ? `${Math.round(status.tamper_monitor.interval_s / 60)} min` : 'off'}
              />
            </div>
            <dl className="grid grid-cols-[130px_1fr] gap-x-3 gap-y-1 text-[11.5px]">
              <dt className="text-muted">Contract</dt>
              <dd className="flex items-center gap-1 font-mono">
                {chain?.contract ?? '—'} {chain?.contract && <CopyButton value={chain.contract} label="Copy contract address" />}
              </dd>
              <dt className="text-muted">Chain head (on-chain)</dt>
              <dd className="font-mono">{shortHash(chain?.latest_chain_head, 20)}</dd>
              <dt className="text-muted">Audit head (database)</dt>
              <dd className="font-mono">{shortHash(status.audit_head, 20)}</dd>
            </dl>
            {scan && (
              <div
                role="status"
                className={`flex items-center gap-2 rounded border px-3 py-2 text-[12px] ${
                  scan.valid
                    ? 'border-status-granted/30 bg-status-granted/10 text-status-granted'
                    : 'border-status-denied/30 bg-status-denied/10 text-status-denied'
                }`}
              >
                {scan.valid ? <ShieldCheck size={14} /> : <ShieldAlert size={14} />}
                {scan.valid
                  ? `All ${scan.batches_checked} anchored batches match the chain.`
                  : `${scan.tampered.length} tampered batch(es) found — alerts published on-chain.`}
              </div>
            )}
          </Panel>

          <Group title={`Tamper alerts (${raisedAlerts} published on-chain)`}>
            {alerts.length === 0 ? (
              <p className="text-[12px] text-muted">No tampering detected.</p>
            ) : (
              <div className="overflow-hidden rounded border border-status-denied/30">
                <table className="w-full text-[11.5px]">
                  <thead className="bg-status-denied/10 text-left text-muted">
                    <tr>
                      <th className="px-3 py-2 font-medium">Detected</th>
                      <th className="px-3 py-2 font-medium">Reason</th>
                      <th className="px-3 py-2 font-medium">Event</th>
                      <th className="px-3 py-2 font-medium">Source</th>
                      <th className="px-3 py-2 font-medium">On-chain alert</th>
                    </tr>
                  </thead>
                  <tbody>
                    {alerts.map((a) => (
                      <tr key={a.alert_id} className="border-t border-border">
                        <td className="px-3 py-2">{new Date(a.detected_at).toLocaleString()}</td>
                        <td className="px-3 py-2 font-medium text-status-denied">{a.reason.replace(/_/g, ' ')}</td>
                        <td className="px-3 py-2 font-mono">{a.sequence ? `#${a.sequence}` : shortHash(a.batch_id, 8)}</td>
                        <td className="px-3 py-2">{a.source}</td>
                        <td className="px-3 py-2 font-mono">
                          {a.status === 'raised' ? shortHash(a.tx_hash, 12) : <span className="text-muted">{a.status}</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Group>

          <Group title="Recent anchored batches">
            {batches.length === 0 ? (
              <p className="text-[12px] text-muted">No batches anchored yet.</p>
            ) : (
              <div className="overflow-hidden rounded border border-border">
                <table className="w-full text-[11.5px]">
                  <thead className="bg-surface text-left text-muted">
                    <tr>
                      <th className="px-3 py-2 font-medium">Events</th>
                      <th className="px-3 py-2 font-medium">Size</th>
                      <th className="px-3 py-2 font-medium">Merkle root</th>
                      <th className="px-3 py-2 font-medium">Status</th>
                      <th className="px-3 py-2 font-medium">Transaction</th>
                      <th className="px-3 py-2 font-medium">Block</th>
                      <th className="px-3 py-2 font-medium">Gas</th>
                    </tr>
                  </thead>
                  <tbody>
                    {batches.map((b) => (
                      <tr key={b.batch_id} className="border-t border-border">
                        <td className="px-3 py-2 font-mono">
                          #{b.first_seq}–{b.last_seq}
                        </td>
                        <td className="px-3 py-2 font-mono">{b.size}</td>
                        <td className="px-3 py-2 font-mono">{shortHash(b.merkle_root, 12)}</td>
                        <td className="px-3 py-2">
                          <StatusPill
                            tone={b.status === 'confirmed' ? 'granted' : b.status === 'failed' ? 'denied' : 'pending'}
                            label={b.status}
                          />
                        </td>
                        <td className="px-3 py-2 font-mono">{shortHash(b.tx_hash, 12)}</td>
                        <td className="px-3 py-2 font-mono">{b.block_number ?? '—'}</td>
                        <td className="px-3 py-2 font-mono">{b.gas_used?.toLocaleString() ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Group>
        </>
      )}
    </div>
  );
}
