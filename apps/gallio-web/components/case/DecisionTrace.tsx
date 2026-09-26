// apps/gallio-web/components/case/DecisionTrace.tsx — brief §7.4 #2: the
// one bold element, a compact read-only flow canvas at 360px embedded in the
// Decision tab. Clicking a node scrolls to its section below. "Open full
// flow" opens a full-screen canvas + inspector (Dialog, since a dedicated
// route for this is Phase 6's aggregate policy-flow page, not this case's).
'use client';

import { useMemo, useState } from 'react';
import { Maximize2 } from 'lucide-react';
import { FlowCanvas } from '@/components/flow/FlowCanvas';
import { InspectorPanel } from '@/components/flow/InspectorPanel';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { buildCaseFlowGraph } from '@/lib/flow/buildCaseFlowGraph';
import type { CaseDetail } from '@/lib/types/case';

// Maps a flow-node id to the id of the section below it should scroll to —
// a workspace layout decision (which DOM section corresponds to which trace
// step), not something the graph-builder itself needs to know.
const NODE_SECTION: Record<string, string> = {
  policy: 'section-policy-checks',
  affordability: 'section-affordability',
  model: 'section-reasons',
  recommendation: 'section-reasons',
};

export function DecisionTrace({ caseDetail }: { caseDetail: CaseDetail }) {
  const { nodes, edges } = useMemo(() => buildCaseFlowGraph(caseDetail), [caseDetail]);
  const [fullScreen, setFullScreen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  function handleEmbeddedClick(nodeId: string) {
    const sectionId = NODE_SECTION[nodeId];
    if (sectionId) document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  const selectedNode = nodes.find((n) => n.id === selectedId);

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <h3 className="text-title-sm font-semibold text-text">Decision trace</h3>
        <button onClick={() => setFullScreen(true)} className="flex items-center gap-1.5 text-caption font-medium text-accent-text hover:underline">
          <Maximize2 size={12} />
          Open full flow
        </button>
      </div>
      <FlowCanvas nodes={nodes} edges={edges} onNodeClick={handleEmbeddedClick} height={360} />

      <Dialog open={fullScreen} onOpenChange={setFullScreen}>
        <DialogContent className="!max-w-[calc(100%-4rem)] !max-h-[calc(100%-4rem)] h-[85vh] w-[95vw] gap-0 p-0">
          <div className="flex h-full">
            <div className="flex-1 p-2">
              <FlowCanvas nodes={nodes} edges={edges} onNodeClick={setSelectedId} height="100%" />
            </div>
            {selectedNode && <InspectorPanel data={selectedNode.data} onClose={() => setSelectedId(null)} />}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
