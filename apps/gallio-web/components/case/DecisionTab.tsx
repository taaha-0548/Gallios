// apps/gallio-web/components/case/DecisionTab.tsx — brief §7.4 Decision tab,
// every component in the order the brief specifies. Section anchors match
// DecisionTrace's NODE_SECTION map, so clicking a trace node scrolls here.
import { DecisionBanner } from '@/components/DecisionBanner';
import { DecisionTrace } from './DecisionTrace';
import { PolicyCheckTable } from './PolicyCheckTable';
import { AffordabilityPanel } from './AffordabilityPanel';
import { ReasonList } from './ReasonList';
import { VerificationTable } from './VerificationTable';
import { ScorePlacement } from '@/components/charts/ScorePlacement';
import { ExplanationBlock } from './ExplanationBlock';
import { FairnessNote } from './FairnessNote';
import { AnalystActionPanel, type AnalystAction } from './AnalystActionPanel';
import { Group } from '@/components/Surface';
import { EmptyState } from '@/components/EmptyState';
import { Workflow } from 'lucide-react';
import type { CaseDetail, CounterOffer } from '@/lib/types/case';

export function DecisionTab({
  caseDetail,
  onRecordDecision,
}: {
  caseDetail: CaseDetail;
  onRecordDecision: (result: { action: AnalystAction; offer?: CounterOffer; overrideReason?: string; comment?: string }) => void;
}) {
  const { decision } = caseDetail;

  if (!decision) {
    return <EmptyState icon={Workflow} title="No recommendation yet" description="This application is still gathering consented data." />;
  }

  return (
    <div className="flex flex-col gap-6 pb-4">
      <DecisionBanner decision={decision} />

      <DecisionTrace caseDetail={caseDetail} />

      <Group title="Policy checks" className="scroll-mt-4" >
        <div id="section-policy-checks">
          <PolicyCheckTable rows={decision.policyChecks} />
        </div>
      </Group>

      <Group title="Affordability" className="scroll-mt-4">
        <div id="section-affordability">
          <AffordabilityPanel dbr={decision.dbr} counterOffers={decision.counterOffers} />
        </div>
      </Group>

      <Group title="Reasons" className="scroll-mt-4">
        <div id="section-reasons">
          <ReasonList reasons={decision.reasons} />
        </div>
      </Group>

      <Group title="Verification">
        <VerificationTable rows={decision.verifications} exposureMatches={decision.exposureMatches} />
      </Group>

      <ScorePlacement scoreBand={decision.scoreBand} />

      <ExplanationBlock explanation={decision.explanation} />

      <FairnessNote excludedAttributes={decision.excludedAttributes} />

      {!decision.decidedAt && <AnalystActionPanel decision={decision} onRecord={onRecordDecision} />}
    </div>
  );
}
