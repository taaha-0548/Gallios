// apps/gallio-web/app/flow/page.tsx
// Placeholder for the policy decision-flow canvas (brief §5.4, §7.7) — built
// in Phase 6 on @xyflow/react + @dagrejs/dagre, once the data layer (Phase 2)
// and case workspace (Phase 4) it depends on exist. See REDESIGN_NOTES.md.
'use client';

import { Workflow } from 'lucide-react';
import { PageHeader, PageContainer } from '@/components/PageHeader';
import { EmptyState } from '@/components/EmptyState';

export default function DecisionFlowPage() {
  return (
    <PageContainer>
      <PageHeader title="Decision flow" subtitle="Personal Finance policy · v1.3" />
      <EmptyState
        icon={Workflow}
        title="The decision-flow canvas is being rebuilt"
        description="This page will show the full policy as a node canvas, with a champion/challenger analytics panel. Scheduled for Phase 6 of the ABL redesign."
      />
    </PageContainer>
  );
}
