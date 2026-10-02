// apps/gallio-web/components/AnalyticsPanel.tsx — brief §7.7. Real
// computation over the 12 mock fixtures (see lib/mock/backtest.ts) —
// "Expected loss" from the brief's example is omitted: this codebase has no
// default/loss data anywhere to honestly back that number (see
// REDESIGN_NOTES.md). The subtitle names the real portfolio size (12), not
// the brief's illustrative "1,100".
'use client';

import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { X } from 'lucide-react';
import { Panel } from '@/components/Surface';
import { ChartTooltip } from '@/components/charts/ChartTooltip';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { MOCK_CASES } from '@/lib/mock/cases';
import { BACKTEST_PORTFOLIO_SIZE, runBacktest } from '@/lib/mock/backtest';
import { POLICY_V1_3, POLICY_V1_4, recommendationForPolicy } from '@/lib/policy';

const RESULT_A = runBacktest(POLICY_V1_3);
const RESULT_B = runBacktest(POLICY_V1_4);

function ComparisonCard({
  title,
  formatA,
  formatB,
  higherIsBetter = true,
}: {
  title: string;
  formatA: number;
  formatB: number;
  higherIsBetter?: boolean;
}) {
  const better = higherIsBetter ? formatB > formatA : formatB < formatA;
  const delta = Math.abs(formatB - formatA);

  return (
    <Panel className="flex flex-col gap-3 p-4">
      <h3 className="text-title-sm font-semibold text-text">{title}</h3>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <div className="text-caption text-text-tertiary">{POLICY_V1_3.label}</div>
          <div className="text-figure font-semibold text-text">{formatA}%</div>
        </div>
        <div>
          <div className="text-caption text-text-tertiary">{POLICY_V1_4.label}</div>
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <span className="text-figure font-semibold text-text">{formatB}%</span>
            {delta > 0 && (
              <span className={`whitespace-nowrap rounded-full px-1.5 py-0.5 text-caption font-medium ${better ? 'bg-success-bg text-success' : 'bg-danger-bg text-danger'}`}>
                {better ? '+' : '-'}
                {delta.toFixed(1)} pts
              </span>
            )}
          </div>
        </div>
      </div>
    </Panel>
  );
}

function OutcomeMixBar({ result, policy }: { result: ReturnType<typeof runBacktest>; policy: typeof POLICY_V1_3 }) {
  const total = result.totalCount || 1;
  const segs = [
    { label: 'Approve', count: result.approveCount, color: 'var(--success)' },
    { label: 'Refer', count: result.referCount, color: 'var(--warning)' },
    { label: 'Decline', count: result.declineCount, color: 'var(--danger)' },
  ];
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-caption text-text-tertiary">{policy.label}</span>
      <div className="flex h-6 w-full overflow-hidden rounded-md">
        {segs.map((s) =>
          s.count > 0 ? (
            <div
              key={s.label}
              style={{ width: `${(s.count / total) * 100}%`, backgroundColor: s.color }}
              className="flex items-center justify-center text-caption font-medium text-white"
              title={`${s.label}: ${s.count}`}
            >
              {Math.round((s.count / total) * 100)}%
            </div>
          ) : null,
        )}
      </div>
    </div>
  );
}

const DBR_BUCKETS = [
  { label: '<20%', test: (d: number) => d < 0.2 },
  { label: '20-40%', test: (d: number) => d >= 0.2 && d < 0.4 },
  { label: '40-55%', test: (d: number) => d >= 0.4 && d < 0.55 },
  { label: '55%+', test: (d: number) => d >= 0.55 },
];

function dbrDistribution(policy: typeof POLICY_V1_3) {
  const scored = MOCK_CASES.filter((c) => c.decision);
  return DBR_BUCKETS.map((bucket) => {
    const inBucket = scored.filter((c) => bucket.test(c.decision!.dbr.dbrRatio));
    const row: Record<string, number | string> = { bucket: bucket.label };
    for (const rec of ['approve', 'refer', 'decline'] as const) {
      row[rec] = inBucket.filter((c) => recommendationForPolicy(c.decision!.scoreBand.score, policy) === rec).length;
    }
    return row;
  });
}

function DistributionMiniChart({ policy }: { policy: typeof POLICY_V1_3 }) {
  const data = dbrDistribution(policy);
  return (
    <div>
      <span className="text-caption text-text-tertiary">{policy.label}</span>
      <div style={{ height: 140 }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
            <CartesianGrid vertical={false} strokeDasharray="3 3" stroke="var(--border)" />
            <XAxis dataKey="bucket" tick={{ fontSize: 11, fill: 'var(--text-tertiary)' }} axisLine={{ stroke: 'var(--border)' }} tickLine={false} />
            <YAxis tick={{ fontSize: 11, fill: 'var(--text-tertiary)' }} axisLine={false} tickLine={false} width={20} allowDecimals={false} />
            <Tooltip content={<ChartTooltip />} cursor={{ fill: 'var(--surface-muted)' }} />
            <Bar dataKey="approve" name="Approve" stackId="s" fill="var(--success)" isAnimationActive={false} />
            <Bar dataKey="refer" name="Refer" stackId="s" fill="var(--warning)" isAnimationActive={false} />
            <Bar dataKey="decline" name="Decline" stackId="s" fill="var(--danger)" radius={[2, 2, 0, 0]} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <p className="text-center text-caption text-accent-text">decision.dbr.dbrRatio</p>
    </div>
  );
}

export function AnalyticsPanel({ onClose, className }: { onClose?: () => void; className?: string }) {
  return (
    <div className={cn('flex flex-col bg-surface', className)}>
      <div className="flex shrink-0 items-center justify-between border-b border-border p-4">
        <h2 className="text-title font-semibold text-text">Analytics</h2>
        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm">
            + Add chart
          </Button>
          {onClose && (
            <button onClick={onClose} className="flex h-7 w-7 items-center justify-center rounded-md text-text-tertiary hover:bg-surface-muted">
              <X size={15} />
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-4">
        <p className="text-caption text-text-tertiary">Backtest on {BACKTEST_PORTFOLIO_SIZE} synthetic applications</p>

        <ComparisonCard title="Approval rate" formatA={RESULT_A.approvalRatePct} formatB={RESULT_B.approvalRatePct} />
        <ComparisonCard title="Median debt burden" formatA={RESULT_A.medianDbrPct} formatB={RESULT_B.medianDbrPct} higherIsBetter={false} />
        <ComparisonCard title="Auto-decision rate" formatA={RESULT_A.autoDecisionRatePct} formatB={RESULT_B.autoDecisionRatePct} />

        <Panel className="flex flex-col gap-3 p-4">
          <h3 className="text-title-sm font-semibold text-text">Outcome mix</h3>
          <OutcomeMixBar result={RESULT_A} policy={POLICY_V1_3} />
          <OutcomeMixBar result={RESULT_B} policy={POLICY_V1_4} />
        </Panel>

        <Panel className="flex flex-col gap-3 p-4">
          <h3 className="text-title-sm font-semibold text-text">Debt burden distribution by outcome</h3>
          <div className="grid grid-cols-2 gap-3">
            <DistributionMiniChart policy={POLICY_V1_3} />
            <DistributionMiniChart policy={POLICY_V1_4} />
          </div>
        </Panel>
      </div>
    </div>
  );
}
