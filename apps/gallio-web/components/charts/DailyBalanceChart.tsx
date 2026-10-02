// apps/gallio-web/components/charts/DailyBalanceChart.tsx — brief §6.2 #2.
// Indigo line + light area fill, a reference line at the proposed monthly
// instalment, and days where balance fell below it marked in warning.
'use client';

import { Area, CartesianGrid, ComposedChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ChartCard } from './ChartCard';
import { ChartTooltip } from './ChartTooltip';
import type { DailyBalancePoint } from '@/lib/types/case';

function abbreviate(n: number): string {
  if (n >= 1_000_000) return `Rs ${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `Rs ${Math.round(n / 1000)}k`;
  return `Rs ${n}`;
}

export function DailyBalanceChart({ data, instalmentPKR }: { data: DailyBalancePoint[]; instalmentPKR: number }) {
  const belowDays = data.filter((d) => d.balancePKR < instalmentPKR).length;

  return (
    <ChartCard
      title="Average daily balance"
      subtitle={`Last ${data.length} days`}
      tableColumns={['Date', 'Balance']}
      tableRows={data.map((d) => [d.date, `Rs ${d.balancePKR.toLocaleString()}`])}
    >
      <div style={{ height: 220 }}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
            <CartesianGrid vertical={false} strokeDasharray="3 3" stroke="var(--border)" />
            <XAxis dataKey="date" tick={{ fontSize: 12, fill: 'var(--text-tertiary)' }} axisLine={{ stroke: 'var(--border)' }} tickLine={false} interval="preserveStartEnd" minTickGap={56} />
            <YAxis
              tick={{ fontSize: 12, fill: 'var(--text-tertiary)' }}
              axisLine={false}
              tickLine={false}
              width={48}
              tickFormatter={abbreviate}
            />
            <Tooltip content={<ChartTooltip />} />
            <Area
              type="monotone"
              dataKey="balancePKR"
              name="Balance"
              stroke="#4F46E5"
              strokeWidth={2}
              fill="#4F46E5"
              fillOpacity={0.1}
              isAnimationActive={false}
              dot={(props: { cx: number; cy: number; payload: DailyBalancePoint }) =>
                props.payload.balancePKR < instalmentPKR ? (
                  <circle key={props.payload.date} cx={props.cx} cy={props.cy} r={2.5} fill="var(--warning)" stroke="none" />
                ) : (
                  <svg key={props.payload.date} />
                )
              }
            />
            <ReferenceLine
              y={instalmentPKR}
              stroke="var(--text-tertiary)"
              strokeDasharray="4 4"
              label={{ value: `New instalment Rs ${instalmentPKR.toLocaleString()}`, position: 'insideTopRight', fontSize: 12, fill: 'var(--text-tertiary)' }}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      {belowDays > 0 && (
        <p className="text-caption text-warning">
          Balance fell below the proposed instalment on {belowDays} of the last {data.length} days (marked above).
        </p>
      )}
    </ChartCard>
  );
}
