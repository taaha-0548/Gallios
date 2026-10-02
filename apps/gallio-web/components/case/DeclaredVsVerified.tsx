// apps/gallio-web/components/case/DeclaredVsVerified.tsx — what the applicant
// wrote on the form next to what the consented data shows, one block per item,
// with a result (status mark plus word) and a one-line note when something
// doesn't line up.
import { StatusMark, type StatusMarkShape, type StatusMarkTone } from '@/components/StatusMark';
import { DecisionCard } from './DecisionCard';
import type { VerificationResult, VerificationRow } from '@/lib/types/case';
import { cn } from '@/lib/utils';

const RESULT: Record<VerificationResult, { label: string; tone: StatusMarkTone; shape: StatusMarkShape; badge: string }> = {
  match: { label: 'Match', tone: 'success', shape: 'solid', badge: 'bg-success-bg text-success' },
  mismatch_within_tolerance: { label: 'Within tolerance', tone: 'warning', shape: 'half', badge: 'bg-warning-bg text-warning' },
  mismatch: { label: 'Mismatch', tone: 'danger', shape: 'solid', badge: 'bg-danger-bg text-danger' },
  undisclosed: { label: 'Not declared', tone: 'danger', shape: 'ring', badge: 'bg-danger-bg text-danger' },
};

export function DeclaredVsVerified({ rows, highlighted }: { rows: VerificationRow[]; highlighted?: boolean }) {
  return (
    <DecisionCard
      id="section-declared"
      title="Declared vs verified"
      subtitle="Application compared with consented data"
      size="md"
      highlighted={highlighted}
    >
      <ul>
        {rows.map((row) => {
          const r = RESULT[row.result];
          return (
            <li key={row.item} className="flex flex-col gap-1 border-t border-surface-muted py-3">
              <div className="flex items-center justify-between">
                <span className="text-body-strong font-medium text-text">{row.item}</span>
                <span className={cn('inline-flex h-6 items-center gap-1.5 whitespace-nowrap rounded-sm px-2 text-caption font-medium', r.badge)}>
                  <StatusMark tone={r.tone} shape={r.shape} size={8} />
                  {r.label}
                </span>
              </div>
              <dl className="grid grid-cols-2 gap-2">
                <div className="flex flex-col">
                  <dt className="text-caption text-text-tertiary">Declared</dt>
                  <dd className="text-body tabular-nums text-text">{row.declaredValue}</dd>
                </div>
                <div className="flex flex-col">
                  <dt className="text-caption text-text-tertiary">Verified</dt>
                  <dd className="text-body tabular-nums text-text">{row.verifiedValue}</dd>
                </div>
              </dl>
              {row.note && <span className="text-caption text-danger">{row.note}</span>}
            </li>
          );
        })}
      </ul>
    </DecisionCard>
  );
}
