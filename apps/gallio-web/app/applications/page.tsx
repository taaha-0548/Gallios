// apps/gallio-web/app/applications/page.tsx
'use client';

import { useRouter } from 'next/navigation';
import ApplicationTable, { type LoanApplication } from '@/components/ApplicationTable';
import { PageHeader, PageContainer } from '@/components/PageHeader';

// This becomes the Queue screen in Phase 3 (brief §7.3: saved-view tabs,
// filter chips, the new DataTable columns). For now it's wrapped in the new
// page chrome so it isn't edge-to-edge under the repainted AppShell, but the
// table below it is still the pre-redesign ApplicationTable with its
// hardcoded sample rows — see REDESIGN_NOTES.md "Screens not yet migrated".
export default function ApplicationsPage() {
  const router = useRouter();

  function handleSelectApplication(app: LoanApplication) {
    router.push(`/applications/${encodeURIComponent(app.cnic)}`);
  }

  return (
    <PageContainer>
      <PageHeader title="Applications" subtitle="Credit underwriting cases and consent status" />
      <ApplicationTable
        partnerToken=""
        onNewApplication={() => router.push('/new')}
        onSelectApplication={handleSelectApplication}
      />
    </PageContainer>
  );
}
