// apps/gallio-web/components/charts/ReasonContributionsChart.tsx — brief
// §6.2 #4: horizontal diverging bar chart, up to 6 reasons, extending right
// (helps, success) or left (hurts, danger) from a centre axis.
'use client';

import { Bar, BarChart, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ChartCard } from './ChartCard';
import type { ReasonRow } from '@/lib/types/case';

function ReasonTooltip({ active, payload }: { active?: boolean; payload?: { payload: ReasonRow & { signedImpact: number } }[] }) {
  if (!active || !payload || payload.length === 0) return null;
  const r = payload[0].payload;
  return (
    <div className="max-w-xs rounded-lg border border-border bg-surface p-2.5 shadow-float">
      <div className="text-caption font-medium text-text">{r.label}</div>
      <div className="mt-1 text-caption text-text-secondary">{r.evidence.detail}</div>
      <div className="mt-1 text-caption text-text-tertiary">Source: {r.evidence.source}</div>
    </div>
  );
}

export function ReasonContributionsChart({ reasons }: { reasons: ReasonRow[] }) {
  const top = [...reasons]
    .sort((a, b) => b.impact - a.impact)
    .slice(0, 6)
    .map((r) => ({ ...r, signedImpact: r.direction === 'helps' ? r.impact : -r.impact }));

  return (
    <ChartCard
      title="Reason contributions"
      subtitle="Effect on score (points), largest first"
      legend={[
        { label: 'Helps', color: 'var(--success)' },
        { label: 'Hurts', color: 'var(--danger)' },
      ]}
      tableColumns={['Reason', 'Direction', 'Effect on score (points)']}
      tableRows={top.map((r) => [r.label, r.direction, String(r.impact)])}
    >
      <div style={{ height: Math.max(160, top.length * 36 + 40) }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={top} layout="vertical" margin={{ top: 4, right: 16, left: 8, bottom: 0 }}>
            <XAxis type="number" tick={{ fontSize: 12, fill: 'var(--text-tertiary)' }} axisLine={false} tickLine={false} />
            <YAxis
              dataKey="label"
              type="category"
              width={200}
              tick={{ fontSize: 12, fill: 'var(--text-secondary)' }}
              axisLine={false}
              tickLine={false}
            />
            <ReferenceLine x={0} stroke="var(--border-strong)" />
            <Tooltip content={<ReasonTooltip />} cursor={{ fill: 'var(--surface-muted)' }} />
            <Bar dataKey="signedImpact" radius={[2, 2, 2, 2]} isAnimationActive={false}>
              {top.map((r) => (
                <Cell key={r.code} fill={r.direction === 'helps' ? 'var(--success)' : 'var(--danger)'} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </ChartCard>
  );
}
