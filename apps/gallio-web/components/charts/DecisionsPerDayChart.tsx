// apps/gallio-web/components/charts/DecisionsPerDayChart.tsx — brief §6.2 #7
// "Decisions per day, last 30 days": stacked vertical bars, status colours
// (Approve/Refer/Decline), horizontal-only dashed gridlines, no vertical
// gridlines/border/3D/gradient (brief §6.1).
'use client';

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ChartCard } from './ChartCard';
import { ChartTooltip } from './ChartTooltip';
import { getDecisionsPerDay } from '@/lib/mock/reports';

const COLORS = { approve: 'var(--success)', refer: 'var(--warning)', decline: 'var(--danger)' };

export function DecisionsPerDayChart() {
  const data = getDecisionsPerDay();
  const displayData = data.map((d) => ({ ...d, label: d.date.slice(5) }));

  return (
    <ChartCard
      title="Decisions per day"
      subtitle="Last 30 days, all analysts"
      legend={[
        { label: 'Approve', color: 'var(--success)' },
        { label: 'Refer', color: 'var(--warning)' },
        { label: 'Decline', color: 'var(--danger)' },
      ]}
      tableColumns={['Date', 'Approve', 'Refer', 'Decline']}
      tableRows={data.map((d) => [d.date, String(d.approve), String(d.refer), String(d.decline)])}
    >
      <div style={{ height: 220 }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={displayData} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
            <CartesianGrid vertical={false} strokeDasharray="3 3" stroke="var(--border)" />
            <XAxis
              dataKey="label"
              tick={{ fontSize: 12, fill: 'var(--text-tertiary)' }}
              axisLine={{ stroke: 'var(--border)' }}
              tickLine={false}
              interval={4}
            />
            <YAxis tick={{ fontSize: 12, fill: 'var(--text-tertiary)' }} axisLine={false} tickLine={false} width={24} />
            <Tooltip content={<ChartTooltip />} cursor={{ fill: 'var(--surface-muted)' }} />
            <Bar dataKey="approve" name="Approve" stackId="d" fill={COLORS.approve} radius={[0, 0, 0, 0]} isAnimationActive={false} />
            <Bar dataKey="refer" name="Refer" stackId="d" fill={COLORS.refer} isAnimationActive={false} />
            <Bar dataKey="decline" name="Decline" stackId="d" fill={COLORS.decline} radius={[2, 2, 0, 0]} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </ChartCard>
  );
}
