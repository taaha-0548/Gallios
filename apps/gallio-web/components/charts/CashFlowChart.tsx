// apps/gallio-web/components/charts/CashFlowChart.tsx — brief §6.2 #1.
// Grouped bars per month, "Money in" (indigo) / "Money out" (light indigo),
// with a marker on months where a salary credit was detected.
'use client';

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ChartCard } from './ChartCard';
import type { CashFlowMonth } from '@/lib/types/case';

function abbreviate(n: number): string {
  if (n >= 1_000_000) return `Rs ${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `Rs ${Math.round(n / 1000)}k`;
  return `Rs ${n}`;
}

function CashFlowTooltip({ active, payload, label }: { active?: boolean; payload?: { payload: CashFlowMonth }[]; label?: string }) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0].payload;
  return (
    <div className="rounded-lg border border-border bg-surface p-2.5 shadow-float">
      <div className="mb-1.5 text-caption font-medium text-text">{label}</div>
      <div className="flex flex-col gap-1 text-caption">
        <div className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-text-secondary">
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: '#4F46E5' }} />
            Money in
          </span>
          <span className="font-mono tabular-nums text-text">Rs {point.moneyInPKR.toLocaleString()}</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-text-secondary">
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: '#C7D2FE' }} />
            Money out
          </span>
          <span className="font-mono tabular-nums text-text">Rs {point.moneyOutPKR.toLocaleString()}</span>
        </div>
        {point.salaryCredit && (
          <div className="mt-1 border-t border-border pt-1 text-text-secondary">
            Salary credit Rs {point.salaryCredit.amountPKR.toLocaleString()} on {point.salaryCredit.date} from{' '}
            {point.salaryCredit.employer}
          </div>
        )}
      </div>
    </div>
  );
}

export function CashFlowChart({ data, institutions }: { data: CashFlowMonth[]; institutions: string }) {
  return (
    <ChartCard
      title="Monthly cash flow"
      subtitle={`${institutions}, last ${data.length} months`}
      legend={[
        { label: 'Money in', color: '#4F46E5' },
        { label: 'Money out', color: '#C7D2FE' },
      ]}
      tableColumns={['Month', 'Money in', 'Money out', 'Salary credit']}
      tableRows={data.map((d) => [
        d.month,
        `Rs ${d.moneyInPKR.toLocaleString()}`,
        `Rs ${d.moneyOutPKR.toLocaleString()}`,
        d.salaryCredit ? `Rs ${d.salaryCredit.amountPKR.toLocaleString()} — ${d.salaryCredit.employer}` : 'None detected',
      ])}
    >
      <div style={{ height: 260 }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 4, right: 4, left: 0, bottom: 0 }} barGap={2}>
            <CartesianGrid vertical={false} strokeDasharray="3 3" stroke="var(--border)" />
            <XAxis dataKey="month" tick={{ fontSize: 12, fill: 'var(--text-tertiary)' }} axisLine={{ stroke: 'var(--border)' }} tickLine={false} />
            <YAxis
              tick={{ fontSize: 12, fill: 'var(--text-tertiary)' }}
              axisLine={false}
              tickLine={false}
              width={48}
              tickFormatter={abbreviate}
            />
            <Tooltip content={<CashFlowTooltip />} cursor={{ fill: 'var(--surface-muted)' }} />
            <Bar dataKey="moneyInPKR" name="Money in" fill="#4F46E5" radius={[2, 2, 0, 0]} isAnimationActive={false} />
            <Bar dataKey="moneyOutPKR" name="Money out" fill="#C7D2FE" radius={[2, 2, 0, 0]} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </ChartCard>
  );
}
