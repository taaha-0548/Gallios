// apps/gallio-web/components/case/DbrBars.tsx — the affordability picture:
// one stacked bar per scenario (at the requested amount, at the recommended
// offer), a dashed line at the SBP limit, and the resulting debt burden
// beside each bar. Every width and the line's position are computed from the
// amounts, the net income and lib/policy.ts's limit; none are typed in.
import { dbrBarLimitLinePct, dbrBarSegmentPct, SBP_DBR_GUIDANCE_LIMIT } from '@/lib/policy';
import { isOverLimit } from '@/lib/decisionView';
import type { DbrBreakdown } from '@/lib/types/case';
import { cn } from '@/lib/utils';

type Segment = { key: string; label: string; amountPKR: number; className: string };

function segmentsFor(dbr: DbrBreakdown, newLabel: string, newClass: string): Segment[] {
  return [
    { key: 'existing', label: 'Existing instalments', amountPKR: dbr.existingInstalmentsPKR, className: 'bg-text-tertiary' },
    { key: 'cards', label: 'Card obligation', amountPKR: dbr.cardObligationPKR, className: 'bg-text-quaternary' },
    { key: 'rent', label: 'Rent', amountPKR: dbr.rentPKR, className: 'bg-category-split-ink' },
    { key: 'new', label: newLabel, amountPKR: dbr.newInstalmentPKR, className: newClass },
  ].filter((s) => s.amountPKR > 0);
}

function Row({ label, dbr, segments }: { label: string; dbr: DbrBreakdown; segments: Segment[] }) {
  const over = isOverLimit(dbr.dbrRatio);
  return (
    <div className="flex items-center gap-4">
      <span className="w-dbr-label shrink-0 text-body text-text-secondary">{label}</span>
      <div className="relative h-bar-lg min-w-0 flex-1 rounded-md bg-surface-muted">
        <div className="flex h-full overflow-hidden rounded-md">
          {segments.map((s) => (
            <div
              key={s.key}
              data-testid="dbr-segment"
              data-segment={s.key}
              className={cn('h-full', s.className)}
              style={{ width: `${dbrBarSegmentPct(s.amountPKR, dbr.netIncomePKR)}%` }}
            />
          ))}
        </div>
        <div
          data-testid="dbr-limit-line"
          aria-hidden="true"
          className="absolute -bottom-1.5 -top-1.5 border-l-2 border-dashed border-text"
          style={{ left: `${dbrBarLimitLinePct()}%` }}
        />
      </div>
      <span
        className={cn(
          'w-dbr-value shrink-0 text-right text-title-sm font-semibold tabular-nums',
          over ? 'text-danger' : 'text-success',
        )}
      >
        {(dbr.dbrRatio * 100).toFixed(1)}%
      </span>
    </div>
  );
}

export function DbrBars({ requested, offer }: { requested: DbrBreakdown; offer?: DbrBreakdown | null }) {
  const requestedSegments = segmentsFor(requested, 'Requested instalment', 'bg-accent-muted');
  const offerSegments = offer ? segmentsFor(offer, 'Offer instalment', 'bg-accent') : [];

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-4">
        <Row label="At requested amount" dbr={requested} segments={requestedSegments} />
        {offer && <Row label="At recommended offer" dbr={offer} segments={offerSegments} />}
        <div className="flex gap-4">
          <span className="w-dbr-label shrink-0" />
          <div className="relative h-4 min-w-0 flex-1">
            <span
              className="absolute -translate-x-1/2 whitespace-nowrap text-caption font-medium text-text"
              style={{ left: `${dbrBarLimitLinePct()}%` }}
            >
              SBP limit {Math.round(SBP_DBR_GUIDANCE_LIMIT * 100)}%
            </span>
          </div>
          <span className="w-dbr-value shrink-0" />
        </div>
      </div>

      <ul className="flex flex-wrap gap-x-5 gap-y-1 text-section-subtitle text-text-secondary">
        {[...requestedSegments, ...(offer ? offerSegments.slice(-1) : [])].map((s) => (
          <li key={`${s.key}-${s.label}`} className="inline-flex items-center gap-1.5">
            <span className={cn('size-2.5 rounded-chip', s.className)} aria-hidden="true" />
            {s.label} Rs {s.amountPKR.toLocaleString()}
          </li>
        ))}
      </ul>
    </div>
  );
}
