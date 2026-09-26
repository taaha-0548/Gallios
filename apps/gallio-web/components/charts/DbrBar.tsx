// apps/gallio-web/components/charts/DbrBar.tsx — brief §6.2 #3. A single
// horizontal stacked bar over 100% of net monthly income: existing
// instalments, card obligation, rent, new instalment (indigo), remaining
// income (surface-muted). A vertical marker at the SBP guidance limit.
import { SBP_DBR_GUIDANCE_LIMIT } from '@/lib/policy';
import type { DbrBreakdown } from '@/lib/types/case';

const SEGMENTS: { key: keyof DbrBreakdown; label: string; color: string }[] = [
  { key: 'existingInstalmentsPKR', label: 'Existing instalments', color: '#94A3B8' },
  { key: 'cardObligationPKR', label: 'Card obligation', color: '#C7D2FE' },
  { key: 'rentPKR', label: 'Rent', color: '#EC4899' },
  { key: 'newInstalmentPKR', label: 'New instalment', color: '#4F46E5' },
];

export function DbrBar({ dbr }: { dbr: DbrBreakdown }) {
  const netIncome = dbr.netIncomePKR || 1;
  const used = SEGMENTS.reduce((sum, s) => sum + (dbr[s.key] as number), 0);
  const remaining = Math.max(0, netIncome - used);
  const limitPct = SBP_DBR_GUIDANCE_LIMIT * 100;
  const withinLimit = dbr.dbrRatio <= SBP_DBR_GUIDANCE_LIMIT;
  const pointsAbove = Math.abs((dbr.dbrRatio - SBP_DBR_GUIDANCE_LIMIT) * 100);

  return (
    <div className="flex flex-col gap-3">
      <div className="relative">
        <div className="flex h-6 w-full overflow-hidden rounded-md">
          {SEGMENTS.map((s) => {
            const value = dbr[s.key] as number;
            const pct = (value / netIncome) * 100;
            return pct > 0 ? <div key={s.key} style={{ width: `${pct}%`, backgroundColor: s.color }} title={s.label} /> : null;
          })}
          <div className="bg-surface-muted" style={{ width: `${(remaining / netIncome) * 100}%` }} />
        </div>
        <div
          className="absolute top-0 h-6 w-px bg-text"
          style={{ left: `${limitPct}%` }}
          title={`SBP limit ${limitPct.toFixed(0)}%`}
        />
        <div className="absolute top-7 -translate-x-1/2 text-caption text-text-tertiary" style={{ left: `${limitPct}%` }}>
          SBP limit {limitPct.toFixed(0)}%
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-1.5">
        {SEGMENTS.map((s) => {
          const value = dbr[s.key] as number;
          return (
            <span key={s.key} className="flex items-center gap-1.5 text-caption text-text-secondary">
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: s.color }} />
              {s.label}: Rs {value.toLocaleString()} ({((value / netIncome) * 100).toFixed(1)}%)
            </span>
          );
        })}
      </div>

      <p className={`text-body-strong font-medium ${withinLimit ? 'text-success' : 'text-danger'}`}>
        Debt burden {(dbr.dbrRatio * 100).toFixed(1)}%
        {withinLimit ? ' — within the limit' : ` — ${pointsAbove.toFixed(1)} points above the limit`}
      </p>
    </div>
  );
}
