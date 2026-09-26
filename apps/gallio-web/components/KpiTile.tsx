// apps/gallio-web/components/KpiTile.tsx — brief §5.2. Used only on Home,
// max 4 per row. "text-display" in the brief's component list is this
// codebase's text-figure token (brief §3.2's headline-figure size) — there's
// no separately-named "display" size in the type scale.
'use client';

import { ArrowDown, ArrowUp } from 'lucide-react';
import { Line, LineChart, ResponsiveContainer } from 'recharts';
import { cn } from '@/lib/utils';
import { Panel } from './Surface';

export interface KpiDelta {
  value: string;
  direction: 'up' | 'down';
  /** Whether an increase is good news for this metric — an "up" delta on
      queue age is bad, but on approval rate is good, so the caller decides. */
  good: boolean;
}

export function KpiTile({
  label,
  value,
  delta,
  sparkline,
}: {
  label: string;
  value: string;
  delta?: KpiDelta;
  sparkline?: number[];
}) {
  return (
    <Panel className="flex flex-col gap-1.5 p-4">
      <span className="text-body text-text-secondary">{label}</span>
      <div className="flex items-end justify-between gap-3">
        <span className="text-figure font-semibold text-text">{value}</span>
        {sparkline && sparkline.length > 1 && (
          <div className="h-10 w-20">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={sparkline.map((v, i) => ({ i, v }))}>
                <Line type="monotone" dataKey="v" stroke="#4F46E5" strokeWidth={1.75} dot={false} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>
      {delta && (
        <span
          className={cn(
            'inline-flex w-fit items-center gap-1 rounded-full px-2 py-0.5 text-caption font-medium',
            delta.good ? 'bg-success-bg text-success' : 'bg-danger-bg text-danger',
          )}
        >
          {delta.direction === 'up' ? <ArrowUp size={11} /> : <ArrowDown size={11} />}
          {delta.value}
        </span>
      )}
    </Panel>
  );
}
