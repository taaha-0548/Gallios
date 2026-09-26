// apps/gallio-web/app/analytics/page.tsx
// Placeholder for the champion/challenger analytics page (brief §7.7) —
// built in Phase 6 on Recharts, once the mock backtest data exists.
'use client';

import { BarChart3 } from 'lucide-react';
import { PageHeader, PageContainer } from '@/components/PageHeader';
import { EmptyState } from '@/components/EmptyState';

export default function AnalyticsPage() {
  return (
    <PageContainer>
      <PageHeader title="Analytics" subtitle="Policy comparison and portfolio backtests" />
      <EmptyState
        icon={BarChart3}
        title="Analytics is being rebuilt"
        description="This page will compare policy versions on a backtest portfolio — approval rate, debt burden, auto-decision rate, outcome mix. Scheduled for Phase 6 of the ABL redesign."
      />
    </PageContainer>
  );
}
