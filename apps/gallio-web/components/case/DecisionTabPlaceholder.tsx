// apps/gallio-web/components/case/DecisionTabPlaceholder.tsx — the real
// Decision tab (brief §7.4: DecisionTrace, PolicyCheckTable, DbrBar,
// CounterOfferCards, ReasonList, VerificationTable, score placement,
// ExplanationBlock, FairnessNote, AnalystActionPanel) is Phase 5, which
// depends on the flow-canvas/inspector infrastructure (brief §5.4) built
// first. This shows the compact DecisionBanner (already real) plus what's
// coming, rather than an empty page, following the same pattern as the
// Phase 1 placeholder pages (/flow, /analytics, /consents).
import { Workflow } from 'lucide-react';
import { DecisionBanner } from '@/components/DecisionBanner';
import { EmptyState } from '@/components/EmptyState';
import type { CaseDetail } from '@/lib/types/case';

export function DecisionTabPlaceholder({ caseDetail }: { caseDetail: CaseDetail }) {
  if (!caseDetail.decision) {
    return <EmptyState icon={Workflow} title="No recommendation yet" description="This application is still gathering data." />;
  }
  return (
    <div className="flex flex-col gap-5">
      <DecisionBanner decision={caseDetail.decision} />
      <EmptyState
        icon={Workflow}
        title="The full decision trace is being built"
        description="Policy checks, affordability with counter-offers, reason evidence, verification, and the analyst action panel are scheduled for Phase 5 of the ABL redesign."
      />
    </div>
  );
}
