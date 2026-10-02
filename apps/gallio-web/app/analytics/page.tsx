// apps/gallio-web/app/analytics/page.tsx — the full-page version of the
// Analytics panel (brief §7.7: "a 420px left panel over the policy flow
// (and a full page at /analytics)").
'use client';

import { AnalyticsPanel } from '@/components/AnalyticsPanel';

export default function AnalyticsPage() {
  return (
    <div className="max-w-3xl p-4 sm:p-6">
      <AnalyticsPanel />
    </div>
  );
}
