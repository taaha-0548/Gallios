// apps/gallio-web/components/charts/QueueAgeingChart.tsx — brief §6.2 #7
// "Queue ageing": horizontal bars by age bucket, >5 days in warning colour.
'use client';

import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ChartCard } from './ChartCard';
import { ChartTooltip } from './ChartTooltip';
import { getQueueAgeing } from '@/lib/mock/reports';

export function QueueAgeingChart() {
  const data = getQueueAgeing();

  return (
    <ChartCard
      title="Queue ageing"
      subtitle="Open applications by age, all analysts"
      tableColumns={['Age', 'Applications']}
      tableRows={data.map((d) => [d.bucket, String(d.count)])}
    >
      <div style={{ height: 220 }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} layout="vertical" margin={{ top: 4, right: 16, left: 8, bottom: 0 }}>
            <CartesianGrid horizontal={false} strokeDasharray="3 3" stroke="var(--border)" />
            <XAxis type="number" tick={{ fontSize: 12, fill: 'var(--text-tertiary)' }} axisLine={false} tickLine={false} allowDecimals={false} />
            <YAxis
              dataKey="bucket"
              type="category"
              tick={{ fontSize: 12, fill: 'var(--text-tertiary)' }}
              axisLine={{ stroke: 'var(--border)' }}
              tickLine={false}
              width={72}
            />
            <Tooltip content={<ChartTooltip />} cursor={{ fill: 'var(--surface-muted)' }} />
            <Bar dataKey="count" name="Applications" radius={[0, 4, 4, 0]} isAnimationActive={false}>
              {data.map((d) => (
                <Cell key={d.bucket} fill={d.warning ? 'var(--warning)' : 'var(--accent)'} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </ChartCard>
  );
}
