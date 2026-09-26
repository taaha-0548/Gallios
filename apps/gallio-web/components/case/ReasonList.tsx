// apps/gallio-web/components/case/ReasonList.tsx — brief §7.4 #5: the
// reason-contributions chart, then the same reasons as expandable rows.
import { CheckCircle2, XCircle } from 'lucide-react';
import { ReasonContributionsChart } from '@/components/charts/ReasonContributionsChart';
import type { ReasonRow } from '@/lib/types/case';

export function ReasonList({ reasons }: { reasons: ReasonRow[] }) {
  const sorted = [...reasons].sort((a, b) => b.impact - a.impact);

  return (
    <div className="flex flex-col gap-4">
      <ReasonContributionsChart reasons={reasons} />
      <div className="flex flex-col">
        {sorted.map((r) => (
          <details key={r.code} className="group border-b border-border py-2.5 last:border-b-0">
            <summary className="flex cursor-pointer items-center gap-2 text-body">
              {r.direction === 'helps' ? (
                <CheckCircle2 size={15} className="shrink-0 text-success" />
              ) : (
                <XCircle size={15} className="shrink-0 text-danger" />
              )}
              <span className="text-text">{r.label}</span>
            </summary>
            <div className="mt-2 rounded-md bg-surface-muted p-3 text-caption text-text-secondary">
              <p>{r.evidence.detail}</p>
              <p className="mt-1 text-text-tertiary">Source: {r.evidence.source}</p>
            </div>
          </details>
        ))}
      </div>
    </div>
  );
}
