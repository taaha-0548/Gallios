// apps/gallio-web/app/page.tsx — Home (brief §7.2). Was a bare redirect to
// /applications before Phase 3; now the real dashboard.
'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { format } from 'date-fns';
import { Inbox } from 'lucide-react';
import { getStaffSession, type StaffSession } from '@/lib/session';
import { PageContainer } from '@/components/PageHeader';
import { KpiTile } from '@/components/KpiTile';
import { DecisionBadge } from '@/components/DecisionBadge';
import { EmptyState } from '@/components/EmptyState';
import { DecisionsPerDayChart } from '@/components/charts/DecisionsPerDayChart';
import { QueueAgeingChart } from '@/components/charts/QueueAgeingChart';
import { useCaseList } from '@/hooks/useCases';
import { getHomeKpis, MOCK_NOW } from '@/lib/mock/reports';

function greeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export default function HomePage() {
  // Deferred to post-mount — sessionStorage is unavailable during SSR (see
  // AppShell.tsx for the same pattern and why).
  const [session, setSession] = useState<StaffSession | null>(null);
  useEffect(() => {
    setSession(getStaffSession());
  }, []);

  const { data: cases } = useCaseList();
  const firstName = session?.staff.displayName.split(' ')[0] ?? '';

  // Home's KPIs and "needs your attention" are scoped to the signed-in
  // analyst — computed from the mock case list (brief §10: there is no
  // backend endpoint this could otherwise come from; see
  // lib/dataSource.ts's module comment).
  const kpis = session
    ? getHomeKpis(session.staff.displayName)
    : { awaitingReview: 0, decidedToday: 0, medianDaysToDecision: 0, autoDecisionRatePct: 0 };

  const myOpenCases = (cases ?? [])
    .filter((c) => c.assignedTo === session?.staff.displayName && !c.decided)
    .sort((a, b) => b.ageDays - a.ageDays)
    .slice(0, 5);

  return (
    <PageContainer>
      <header>
        <h1 className="text-title font-semibold text-text">
          {greeting()}
          {firstName ? `, ${firstName}` : ''}
        </h1>
        <p className="mt-0.5 text-body text-text-tertiary">{format(MOCK_NOW, 'd MMM yyyy')}</p>
      </header>

      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <KpiTile label="Awaiting your review" value={String(kpis.awaitingReview)} />
        <KpiTile label="Decided today" value={String(kpis.decidedToday)} />
        <KpiTile label="Median time to decision" value={`${kpis.medianDaysToDecision}d`} />
        <KpiTile label="Auto-decision rate" value={`${kpis.autoDecisionRatePct}%`} />
      </div>

      <section className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4">
        <div className="flex items-center justify-between">
          <h2 className="text-title-sm font-semibold text-text">Needs your attention</h2>
          <Link href="/applications" className="text-caption font-medium text-accent-text hover:underline">
            Open queue
          </Link>
        </div>
        {myOpenCases.length === 0 ? (
          <EmptyState icon={Inbox} title="No applications need your review" description="New applications assigned to you will appear here." />
        ) : (
          <div className="flex flex-col">
            {myOpenCases.map((c) => (
              <Link
                key={c.id}
                href={`/applications/${encodeURIComponent(c.id)}`}
                className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-b border-border py-3 text-body last:border-b-0 hover:bg-surface-muted sm:flex-nowrap sm:justify-between sm:py-2.5"
              >
                <div className="min-w-0 basis-full sm:flex-1 sm:basis-auto">
                  <div className="truncate font-medium text-text">{c.applicantName}</div>
                  <div className="text-caption text-text-tertiary">
                    {c.id} · {c.product}
                  </div>
                </div>
                <span className="shrink-0 text-caption text-text-tertiary">Rs {c.amountPKR.toLocaleString()}</span>
                <DecisionBadge recommendation={c.recommendation} pending={c.awaitingScoring} />
                <span className={`shrink-0 text-caption ${c.ageDays > 3 ? 'text-warning' : 'text-text-tertiary'}`}>{c.ageDays}d</span>
              </Link>
            ))}
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <DecisionsPerDayChart />
        <QueueAgeingChart />
      </div>
    </PageContainer>
  );
}
