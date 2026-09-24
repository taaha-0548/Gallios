// apps/gallio-web/app/applications/page.tsx
'use client';

import { useRouter } from 'next/navigation';
import ApplicationTable, { type LoanApplication } from '@/components/ApplicationTable';

export default function ApplicationsPage() {
  const router = useRouter();

  function handleSelectApplication(app: LoanApplication) {
    router.push(`/applications/${encodeURIComponent(app.cnic)}`);
  }

  return (
    <div className="flex flex-col gap-4">
      <header className="flex items-center justify-between border-b border-border pb-3.5">
        <div>
          <h1 className="text-[17px] font-bold">Applications</h1>
          <p className="mt-0.5 text-[10.5px] text-muted">Credit underwriting cases and consent status</p>
        </div>
      </header>
      <ApplicationTable
        partnerToken=""
        onNewApplication={() => router.push('/new')}
        onSelectApplication={handleSelectApplication}
      />
    </div>
  );
}
