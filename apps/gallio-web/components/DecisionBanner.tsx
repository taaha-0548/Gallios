// apps/gallio-web/components/DecisionBanner.tsx — brief §7.4 #1. `compact`
// is the condensed variant Overview uses; the full variant is the Decision
// tab's own first element (Phase 5).
import { format } from 'date-fns';
import { DecisionBadge } from './DecisionBadge';
import type { Decision } from '@/lib/types/case';

const TONE_BORDER: Record<Decision['recommendation'], string> = {
  approve: 'border-l-success',
  approve_with_changes: 'border-l-success',
  refer: 'border-l-warning',
  decline: 'border-l-danger',
};

export function DecisionBanner({ decision, compact = false }: { decision: Decision; compact?: boolean }) {
  return (
    <div className={`rounded-lg border border-border bg-surface p-6 border-l-4 ${TONE_BORDER[decision.recommendation]}`}>
      <div className="flex items-start justify-between gap-6">
        <div className="flex flex-col gap-2">
          <DecisionBadge recommendation={decision.recommendation} />
          <span className={compact ? 'text-title font-semibold text-text' : 'text-figure font-semibold text-text'}>
            Rs {decision.recommendedAmountPKR.toLocaleString()}
          </span>
          {!compact && (
            <span className="text-body text-text-secondary">
              {decision.tenureMonths} months · instalment Rs {decision.instalmentPKR.toLocaleString()}/mo · You receive Rs{' '}
              {decision.netDisbursementPKR.toLocaleString()} after the processing fee
            </span>
          )}
          <p className="max-w-xl text-body text-text-secondary">{decision.summary}</p>
        </div>
        {!compact && (
          <div className="shrink-0 text-right text-caption text-text-tertiary">
            <div>
              {decision.modelVersion} · {decision.policyVersion}
            </div>
            {decision.decidedAt && <div>Decided {format(new Date(decision.decidedAt), 'd MMM, HH:mm')}</div>}
          </div>
        )}
      </div>
    </div>
  );
}
