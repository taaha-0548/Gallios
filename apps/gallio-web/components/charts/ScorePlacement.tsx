// apps/gallio-web/components/charts/ScorePlacement.tsx — brief §6.2 #6.
// Replaces the old "/1000" gauge entirely: a thin band split into
// Decline/Refer/Approve zones from real policy cutoffs, with a marker for
// this applicant.
import type { ScoreBandInfo } from '@/lib/types/case';

const BAND_LABEL: Record<ScoreBandInfo['band'], string> = {
  decline: 'Decline zone',
  refer: 'Refer zone',
  approve: 'Approve zone',
};

export function ScorePlacement({ scoreBand }: { scoreBand: ScoreBandInfo }) {
  const { score, min, max, band, cutoffs } = scoreBand;
  const range = max - min || 1;
  const declinePct = ((cutoffs.declineMax - min + 1) / range) * 100;
  const referPct = ((cutoffs.referMax - cutoffs.declineMax) / range) * 100;
  const approvePct = 100 - declinePct - referPct;
  const markerPct = ((score - min) / range) * 100;

  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-title-sm font-semibold text-text">Score placement</h3>
      <div className="relative mt-3 h-2 w-full rounded-full">
        <div className="flex h-full w-full overflow-hidden rounded-full">
          <div style={{ width: `${declinePct}%` }} className="bg-danger-bg" />
          <div style={{ width: `${referPct}%` }} className="bg-warning-bg" />
          <div style={{ width: `${approvePct}%` }} className="bg-success-bg" />
        </div>
        <div
          className="absolute -top-1 h-4 w-1 -translate-x-1/2 rounded-full bg-text"
          style={{ left: `${markerPct}%` }}
        />
      </div>
      <div className="flex justify-between text-caption text-text-tertiary">
        <span>{min}</span>
        <span>{cutoffs.declineMax}</span>
        <span>{cutoffs.referMax}</span>
        <span>{max}</span>
      </div>
      <p className="text-body text-text">
        Score {score} · {BAND_LABEL[band]} (
        {band === 'decline' ? `${min}–${cutoffs.declineMax}` : band === 'refer' ? `${cutoffs.declineMax + 1}–${cutoffs.referMax}` : `${cutoffs.referMax + 1}–${max}`}
        )
      </p>
    </div>
  );
}
