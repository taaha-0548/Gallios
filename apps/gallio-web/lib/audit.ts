// apps/gallio-web/lib/audit.ts
// Client for the tamper-evident audit ledger (platform-core /v1/audit/*, SPEC 3.7 / 6.1).
// Every call uses the partner JWT (fetchJwtToken). Responses carry hashes and ids only.

const PLATFORM_CORE_BASE_URL = process.env.NEXT_PUBLIC_PLATFORM_CORE_URL || 'http://localhost:3000';

export type VerifyStatus = 'verified' | 'pending_anchor' | 'mismatch' | 'chain_unavailable';

export interface AuditEvent {
  sequence: number;
  event_id: string;
  application_id: string;
  trace_id: string | null;
  step: string;
  event_type: string;
  payload_hash: string;
  metadata: Record<string, string | number | boolean | null>;
  occurred_at: string;
  prev_hash: string;
  row_hash: string;
  anchor_tx: string | null;
  batch_id: string | null;
}

export interface TamperAlertRef {
  alert_id: string;
  status: 'raised' | 'failed' | 'local_only';
  tx_hash: string | null;
  block_number: number | null;
}

export interface VerifyResult {
  event_id: string;
  sequence: number;
  event_type: string;
  status: VerifyStatus;
  valid: boolean;
  reason: string | null;
  checks: {
    row_integrity: boolean | null;
    chain_link: boolean | null;
    merkle_proof: boolean | null;
    onchain: boolean | null;
  };
  anchored: boolean;
  mode: 'batch' | 'record' | null;
  batch_id: string | null;
  tx_hash: string | null;
  block_number: number | null;
  anchored_at: string | null;
  alert?: TamperAlertRef;
}

export interface LedgerBatch {
  batch_id: string;
  first_seq: number;
  last_seq: number;
  size: number;
  merkle_root: string;
  chain_head: string;
  status: 'pending' | 'confirmed' | 'failed';
  attempts: number;
  last_error: string | null;
  tx_hash: string | null;
  block_number: number | null;
  gas_used: number | null;
  created_at: string;
  confirmed_at: string | null;
}

export interface LedgerStatus {
  mode: 'off' | 'batch' | 'sync';
  chain: {
    backend: string;
    contract?: string | null;
    chain_id?: number;
    block?: number;
    connected?: boolean;
    batch_count?: number;
    last_anchored_seq?: number;
    latest_chain_head?: string;
    recorder?: string | null;
    auditor?: string | null;
    error?: string;
  } | null;
  worker: { running: boolean; batch_size: number; max_wait_s: number; last_error: string | null } | null;
  tamper_monitor: { interval_s: number; last_scan: LedgerScan | null } | null;
  tamper_alerts: number;
  unbatched_rows: number;
  open_batches: number;
  audit_head: string | null;
}

export interface LedgerScan {
  valid: boolean;
  batches_checked: number;
  tampered: Array<{
    batch_id: string;
    first_seq: number;
    last_seq: number;
    tx_hash: string | null;
    problem: string;
    event_id: string | null;
    alert?: TamperAlertRef;
  }>;
}

export interface TamperAlert {
  alert_id: string;
  batch_id: string | null;
  event_id: string | null;
  sequence: number | null;
  reason: string;
  source: 'verify' | 'scan';
  status: 'raised' | 'failed' | 'local_only';
  tx_hash: string | null;
  block_number: number | null;
  error: string | null;
  detected_at: string;
  raised_at: string | null;
}

async function call<T>(token: string, path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${PLATFORM_CORE_BASE_URL}${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...(init.headers ?? {}) },
  });
  if (!res.ok) {
    let message = `Audit request failed (${res.status})`;
    try {
      const body = await res.json();
      message = body?.error?.message ?? body?.message ?? message;
    } catch {
      /* not JSON */
    }
    throw new Error(message);
  }
  return (await res.json()) as T;
}

export async function fetchApplicationTrail(token: string, applicationId: string): Promise<AuditEvent[]> {
  const data = await call<{ events: AuditEvent[] } | null>(token, `/v1/audit/applications/${applicationId}/trail`);
  return data?.events ?? [];
}

export function verifyAuditEvent(token: string, eventId: string): Promise<VerifyResult> {
  return call<VerifyResult>(token, `/v1/audit/verify/${eventId}`);
}

export function fetchLedgerStatus(token: string): Promise<LedgerStatus> {
  return call<LedgerStatus>(token, '/v1/audit/ledger');
}

export function fetchLedgerBatches(token: string, limit = 20): Promise<LedgerBatch[]> {
  return call<LedgerBatch[]>(token, `/v1/audit/ledger/batches?limit=${limit}`);
}

export function fetchTamperAlerts(token: string, limit = 20): Promise<TamperAlert[]> {
  return call<TamperAlert[]>(token, `/v1/audit/ledger/alerts?limit=${limit}`);
}

export function runTamperScan(token: string): Promise<LedgerScan> {
  return call<LedgerScan>(token, '/v1/audit/ledger/scan', { method: 'POST' });
}

/** UI tone for a verification status: green / amber / red (SPEC 6.2). */
export function verifyTone(status: VerifyStatus | undefined): 'granted' | 'pending' | 'denied' | 'neutral' {
  switch (status) {
    case 'verified':
      return 'granted';
    case 'pending_anchor':
      return 'pending';
    case 'mismatch':
      return 'denied';
    default:
      return 'neutral';
  }
}

export const VERIFY_LABEL: Record<VerifyStatus, string> = {
  verified: 'Verified on-chain',
  pending_anchor: 'Pending anchor',
  mismatch: 'Mismatch',
  chain_unavailable: 'Chain unavailable',
};

export const EVENT_LABEL: Record<string, string> = {
  APPLICATION_RECEIVED: 'Application received',
  CONSENT_VERIFIED: 'Consent verified',
  CONSENT_REJECTED: 'Consent rejected',
  DATA_FETCHED: 'Data fetched',
  DATA_VALIDATED: 'Data validated',
  COMPLIANCE_SCREENED: 'Compliance screened',
  FEATURES_BUILT: 'Features built',
  SCORE_ISSUED: 'Score issued',
  PIPELINE_HALTED: 'Pipeline halted',
  PIPELINE_FAILED: 'Pipeline failed',
  MODEL_REGISTERED: 'Model registered',
  FL_MODEL_PUBLISHED: 'Federated model published',
};

export function shortHash(hash: string | null | undefined, n = 10): string {
  if (!hash) return '—';
  const h = hash.startsWith('0x') ? hash.slice(2) : hash;
  return `${hash.startsWith('0x') ? '0x' : ''}${h.slice(0, n)}…`;
}
