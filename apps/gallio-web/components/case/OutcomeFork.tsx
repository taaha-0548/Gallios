// apps/gallio-web/components/case/OutcomeFork.tsx — the fork at the end of the
// decision path: two lanes leave the last step that ran. The branch taken is
// solid accent and ends in the outcome's dot; the other is a dotted grey line
// that goes nowhere. Approve takes the top lane, every other outcome the
// bottom, matching the approved mockup. The coordinates below are drawing
// geometry (SVG path data), not layout sizes.
import { OUTCOME_META, type OutcomeTone } from '@/lib/decisionView';
import type { RecommendationKey } from '@/lib/types/case';
import { cn } from '@/lib/utils';

const TONE_FILL: Record<OutcomeTone, string> = {
  success: 'fill-success',
  warning: 'fill-warning',
  danger: 'fill-danger',
};
const TONE_TEXT: Record<OutcomeTone, string> = {
  success: 'text-success',
  warning: 'text-warning',
  danger: 'text-danger',
};

function laneClass(isTaken: boolean, tone: OutcomeTone): string {
  return isTaken ? cn('text-body-strong font-semibold', TONE_TEXT[tone]) : 'text-caption text-text-quaternary';
}

export function OutcomeFork({
  outcome,
  tone,
  label,
}: {
  outcome: RecommendationKey;
  /** Overrides the outcome's own tone, e.g. once an analyst has decided. */
  tone?: OutcomeTone;
  label?: string;
}) {
  const meta = OUTCOME_META[outcome];
  const taken = meta.takenLane;
  const toneNow = tone ?? meta.tone;
  const topLabel = taken === 'top' ? (label ?? meta.shortLabel) : 'Approve as requested';
  const bottomLabel = taken === 'bottom' ? (label ?? meta.shortLabel) : meta.untakenLabel;

  return (
    <div className="flex shrink-0 items-center" role="img" aria-label={`Outcome: ${label ?? meta.shortLabel}`}>
      <svg width="150" height="96" viewBox="0 0 150 96" fill="none" aria-hidden="true" className="shrink-0">
        <path
          d={taken === 'top' ? 'M0 48 H26 L78 84 H128' : 'M0 48 H26 L70 14 H118'}
          className="stroke-border-strong"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeDasharray="1 5"
        />
        <path
          d={taken === 'top' ? 'M0 48 H26 L70 14 H128' : 'M0 48 H26 L78 84 H128'}
          className="stroke-accent"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="134" cy={taken === 'top' ? 14 : 84} r="7" className={TONE_FILL[toneNow]} />
      </svg>
      <div className="flex h-24 flex-col justify-between py-1">
        <span className={laneClass(taken === 'top', toneNow)}>{topLabel}</span>
        <span className={laneClass(taken === 'bottom', toneNow)}>{bottomLabel}</span>
      </div>
    </div>
  );
}
