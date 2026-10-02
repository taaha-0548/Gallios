// apps/gallio-web/components/case/ReasonList.tsx — "Why": each factor behind
// the score as a diverging bar, factors that hurt on the left of a centre
// line and factors that help on the right, with a signed value and the source
// each came from. Bar length is the factor's share of the largest one, so the
// longest bar always fills its half and the rest are in proportion.
import { SourceChip } from '@/components/SourceChip';
import { DecisionCard } from './DecisionCard';
import { getScoreBand } from '@/lib/policy';
import type { ReasonRow, ScoreBandInfo } from '@/lib/types/case';
import { cn } from '@/lib/utils';

export function ReasonList({
  reasons,
  scoreBand,
  highlighted,
}: {
  reasons: ReasonRow[];
  scoreBand: ScoreBandInfo;
  highlighted?: boolean;
}) {
  const maxImpact = Math.max(...reasons.map((r) => r.impact), 1);
  // Factors that help, strongest first; then factors that hurt, mildest first,
  // so the list reads from most reassuring to most concerning.
  const ordered = [
    ...reasons.filter((r) => r.direction === 'helps').sort((a, b) => b.impact - a.impact),
    ...reasons.filter((r) => r.direction === 'hurts').sort((a, b) => a.impact - b.impact),
  ];
  const band = getScoreBand(scoreBand.score);

  return (
    <DecisionCard
      id="section-why"
      title="Why"
      highlighted={highlighted}
      subtitle={`Relative effect of each factor on the score. Score ${scoreBand.score}, ${band.label.toLowerCase().replace(' zone', '')} band ${band.min}-${band.max}.`}
    >
      <div className="hidden gap-4 text-caption text-text-tertiary sm:flex">
        <span className="min-w-0 flex-1" />
        <div className="flex w-reason-track justify-between">
          <span>Hurts</span>
          <span>Helps</span>
        </div>
        <span className="w-reason-value" />
      </div>

      <ul>
        {ordered.map((r) => {
          const helps = r.direction === 'helps';
          const widthPct = (r.impact / maxImpact) * 100;
          return (
            <li key={r.code} className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-2 border-t border-surface-muted py-3 sm:flex sm:gap-4 sm:py-2">
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="text-body text-text">{r.label}</span>
                <span>
                  <SourceChip>{r.evidence.source}</SourceChip>
                </span>
              </div>
              <div className="order-3 col-span-2 flex w-full items-center sm:order-none sm:w-reason-track" aria-hidden="true">
                <div className="flex w-1/2 justify-end sm:w-reason-half">
                  {!helps && (
                    <div className="h-bar-sm rounded-l-sm bg-danger" style={{ width: `${widthPct}%` }} />
                  )}
                </div>
                <div className="h-bar-lg w-px bg-text-quaternary" />
                <div className="w-1/2 sm:w-reason-half">
                  {helps && <div className="h-bar-sm rounded-r-sm bg-success" style={{ width: `${widthPct}%` }} />}
                </div>
              </div>
              <span
                className={cn(
                  'order-2 text-right text-body-strong font-medium tabular-nums sm:order-none sm:w-reason-value',
                  helps ? 'text-success' : 'text-danger',
                )}
              >
                <span className="sr-only">{helps ? 'Helps by' : 'Hurts by'} </span>
                {helps ? '+' : '−'}
                {r.impact}
              </span>
            </li>
          );
        })}
      </ul>
    </DecisionCard>
  );
}
