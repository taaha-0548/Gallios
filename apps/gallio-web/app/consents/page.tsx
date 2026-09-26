// apps/gallio-web/app/consents/page.tsx
// Placeholder for the consents table (brief §7.6) — built alongside the
// Queue's DataTable in Phase 3, since both are the same TanStack Table
// component. The underlying data layer (lib/consents.ts, hooks/useConsent.ts)
// already exists and works; only the standalone list view is missing.
'use client';

import { ShieldCheck } from 'lucide-react';
import { PageHeader, PageContainer } from '@/components/PageHeader';
import { EmptyState } from '@/components/EmptyState';

export default function ConsentsPage() {
  return (
    <PageContainer>
      <PageHeader title="Consents" subtitle="Every consent request across all applications" />
      <EmptyState
        icon={ShieldCheck}
        title="The consents table is being rebuilt"
        description="This page will list every consent record — applicant, institution, scope, status, and revoke/resend actions. Scheduled for Phase 3 of the ABL redesign."
      />
    </PageContainer>
  );
}
