// apps/gallio-web/components/PipelineSummary.tsx
// Agent-pipeline outcome next to a score (SPEC 6.2): manual-review flag with reasons,
// trace id with copy button, data quality, compliance flags and a link to the audit trail.
'use client';

import Link from 'next/link';
import { AlertTriangle, ShieldCheck } from 'lucide-react';
import type { PipelineSummary as Summary } from '@/lib/api';
import { CopyButton } from './CopyButton';

const REASON_LABEL: Record<string, string> = {
  APPLICATION_VELOCITY: 'Too many applications from this customer in 24h',
  LOW_DATA_QUALITY: 'Data quality below threshold',
  HIGH_P2P_VELOCITY: 'High wallet peer-to-peer transfer share',
  INFLOW_INCOME_MISMATCH: 'Bank inflows far above declared income',
  CREDIT_SHOPPING: 'Many recent bureau inquiries',
};

export function reviewReasonLabel(code: string): string {
  if (code.startsWith('SOURCE_UNAVAILABLE:')) return `Data source unavailable: ${code.split(':')[1]}`;
  return REASON_LABEL[code] ?? code;
}

export function PipelineSummary({ pipeline, correlationId }: { pipeline: Summary; correlationId: string }) {
  return (
    <div className="flex flex-col gap-3">
      {pipeline.manualReviewRequired && (
        <div
          role="alert"
          className="flex gap-3 rounded border border-status-pending/30 bg-status-pending/10 px-4 py-3"
        >
          <AlertTriangle size={16} className="mt-0.5 shrink-0 text-status-pending" />
          <div className="flex flex-col gap-1">
            <span className="text-[13px] font-semibold text-status-pending">Manual review required</span>
            <span className="text-[12px] text-foreground/90">
              The model scored this application, but an underwriter must confirm the decision before it is final.
            </span>
            <ul className="mt-1 list-disc pl-4 text-[12px] text-foreground/90">
              {pipeline.manualReviewReasons.map((r) => (
                <li key={r}>
                  {reviewReasonLabel(r)} <span className="font-mono text-[10.5px] text-muted">({r})</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded border border-border px-4 py-2.5 text-[11.5px]">
        <div className="flex items-center gap-1.5">
          <span className="text-muted">Trace ID</span>
          <span className="font-mono text-foreground" data-testid="trace-id">
            {pipeline.traceId ?? '—'}
          </span>
          {pipeline.traceId && <CopyButton value={pipeline.traceId} label="Copy trace ID" />}
        </div>
        {pipeline.dataQualityScore !== null && (
          <div className="flex items-center gap-1.5">
            <span className="text-muted">Data quality</span>
            <span className="font-mono text-foreground">{Math.round(pipeline.dataQualityScore * 100)}%</span>
          </div>
        )}
        {pipeline.complianceFlags.length > 0 && (
          <div className="flex items-center gap-1.5">
            <span className="text-muted">Compliance flags</span>
            <span className="font-mono text-foreground">{pipeline.complianceFlags.join(', ')}</span>
          </div>
        )}
        <Link
          href={`/audit/${correlationId}`}
          className="ml-auto inline-flex items-center gap-1.5 font-medium text-accent hover:underline"
        >
          <ShieldCheck size={13} />
          Audit trail
        </Link>
      </div>
    </div>
  );
}
