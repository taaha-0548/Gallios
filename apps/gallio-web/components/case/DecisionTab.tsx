// apps/gallio-web/components/case/DecisionTab.tsx — the case's Decision tab,
// built from the approved gallios-case-decision.html mockup: the outcome and
// how it was reached across the top, then reasons, affordability and policy
// rules in the main column, with the analyst's decision, declared-vs-verified,
// data sources and provenance in a right rail. Below 1280px the rail drops
// under the main column; below 1024px the path strip stacks vertically.
'use client';

import { useEffect, useRef, useState } from 'react';
import { Workflow } from 'lucide-react';
import { EmptyState } from '@/components/EmptyState';
import { AffordabilityPanel } from './AffordabilityPanel';
import { DataSourceList } from './DataSourceList';
import { DecisionPathStrip } from './DecisionPathStrip';
import { DeclaredVsVerified } from './DeclaredVsVerified';
import { FairnessNote } from './FairnessNote';
import { LiveScoringPanel } from './LiveScoringPanel';
import { OutcomeSection } from './OutcomeSection';
import { PolicyRuleTable } from './PolicyRuleTable';
import { ProvenanceList } from './ProvenanceList';
import { ReasonList } from './ReasonList';
import { RecordDecisionPanel, type RecordedDecision } from './RecordDecisionPanel';
import { getDataSource } from '@/lib/dataSource';
import { OUTCOME_META, getDataSources, getDecidedMeta, getDecisionPath, getProvenance } from '@/lib/decisionView';
import type { LiveScoringResult } from '@/lib/liveScoring';
import type { CaseDetail, DecisionPathNode } from '@/lib/types/case';
import { usePrefersReducedMotion } from '@/lib/usePrefersReducedMotion';

// Which card explains each kind of path step.
const SECTION_FOR_CATEGORY: Record<string, string> = {
  data: 'section-sources',
  check: 'section-declared',
  split: 'section-policy',
  calc: 'section-affordability',
  model: 'section-why',
};

const HIGHLIGHT_MS = 1600;

export function DecisionTab({
  caseDetail,
  onRecordDecision,
  onApplyLiveScoring,
}: {
  caseDetail: CaseDetail;
  onRecordDecision: (result: RecordedDecision) => void;
  /** Provided by the case page; the live-scoring panel only shows when this is set and NEXT_PUBLIC_DATA_SOURCE=live. */
  onApplyLiveScoring?: (result: LiveScoringResult) => void;
}) {
  const { decision } = caseDetail;
  const reducedMotion = usePrefersReducedMotion();
  const [scoring, setScoring] = useState(false);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  // Bring the path into view when a run starts, so its progress is visible.
  useEffect(() => {
    if (scoring) document.getElementById('decision-path')?.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'center' });
  }, [scoring, reducedMotion]);

  const livePanel =
    getDataSource() === 'live' && onApplyLiveScoring ? (
      <LiveScoringPanel caseDetail={caseDetail} onApply={onApplyLiveScoring} onScoringChange={setScoring} />
    ) : null;

  if (!decision) {
    return (
      <div className="flex flex-col gap-6">
        {livePanel}
        <EmptyState icon={Workflow} title="No recommendation yet" description="This application is still gathering consented data." />
      </div>
    );
  }

  function handleSelectNode(node: DecisionPathNode) {
    const id = SECTION_FOR_CATEGORY[node.category];
    const el = id ? document.getElementById(id) : null;
    if (!id || !el) return;
    el.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'start' });
    setHighlightId(id);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setHighlightId(null), HIGHLIGHT_MS);
  }

  const path = getDecisionPath(caseDetail);
  const decided = getDecidedMeta(decision);
  const meta = OUTCOME_META[decision.recommendation];

  return (
    <div className="flex flex-col gap-5 pb-4">
      {livePanel}

      <OutcomeSection caseDetail={caseDetail}>
        {path.nodes.length > 0 && (
          <DecisionPathStrip
            nodes={path.nodes}
            stoppedAtIndex={path.stoppedAtIndex}
            outcome={decision.recommendation}
            outcomeTone={decided?.tone}
            outcomeLabel={decided ? decided.label : meta.shortLabel}
            running={scoring}
            onSelectNode={handleSelectNode}
          />
        )}
      </OutcomeSection>

      <div className="flex flex-col gap-5 xl:flex-row xl:items-start">
        <div className="flex min-w-0 flex-1 flex-col gap-5">
          {decision.reasons.length > 0 && (
            <ReasonList reasons={decision.reasons} scoreBand={decision.scoreBand} highlighted={highlightId === 'section-why'} />
          )}
          <AffordabilityPanel
            decision={decision}
            requestedAmountPKR={caseDetail.amountPKR}
            highlighted={highlightId === 'section-affordability'}
          />
          {decision.policyChecks.length > 0 && (
            <PolicyRuleTable
              rows={decision.policyChecks}
              policyVersion={decision.policyVersion}
              highlighted={highlightId === 'section-policy'}
            />
          )}
          <FairnessNote excludedAttributes={decision.excludedAttributes} />
        </div>

        <aside className="flex w-full flex-col gap-5 xl:w-aside xl:shrink-0">
          <RecordDecisionPanel decision={decision} onRecord={onRecordDecision} />
          {decision.verifications.length > 0 && (
            <DeclaredVsVerified rows={decision.verifications} highlighted={highlightId === 'section-declared'} />
          )}
          <DataSourceList sources={getDataSources(caseDetail)} highlighted={highlightId === 'section-sources'} />
          <ProvenanceList items={getProvenance(decision)} />
        </aside>
      </div>
    </div>
  );
}
