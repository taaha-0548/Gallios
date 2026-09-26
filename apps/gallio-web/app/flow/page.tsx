// apps/gallio-web/app/flow/page.tsx — the aggregate policy flow (brief §5.4
// "policy flow", §7.7). Full-width canvas with a version pill and a
// togglable left Analytics panel.
//
// Scoping note: the brief says the Analytics panel "can be toggled from the
// icon rail" — this page instead has its own toggle button in its header.
// Making the persistent AppShell icon rail aware of which page it's on (so
// "Analytics" toggles a panel here but navigates to /analytics everywhere
// else) would mean threading page-specific state up through the shell,
// which Phase 1 deliberately kept simple/decoupled from page content (see
// REDESIGN_NOTES.md). A page-local toggle is the same interaction with a
// clearer owner.
'use client';

import { useState } from 'react';
import { PanelRight } from 'lucide-react';
import { FlowCanvas } from '@/components/flow/FlowCanvas';
import { InspectorPanel } from '@/components/flow/InspectorPanel';
import { AnalyticsPanel } from '@/components/AnalyticsPanel';
import { buildPolicyFlowGraph } from '@/lib/flow/buildPolicyFlowGraph';
import { POLICY_VERSIONS } from '@/lib/policy';
import { cn } from '@/lib/utils';

export default function DecisionFlowPage() {
  const [policyKey, setPolicyKey] = useState(POLICY_VERSIONS[0].key);
  const [showAnalytics, setShowAnalytics] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const policy = POLICY_VERSIONS.find((p) => p.key === policyKey)!;
  const { nodes, edges } = buildPolicyFlowGraph(policy);
  const selectedNode = nodes.find((n) => n.id === selectedId);

  return (
    <div className="flex h-[calc(100vh-3.5rem)] flex-col">
      <header className="flex items-center justify-between border-b border-border bg-surface px-6 py-3">
        <div>
          <h1 className="text-title font-semibold text-text">Decision flow</h1>
          <p className="text-caption text-text-tertiary">Personal Finance policy — all applications</p>
        </div>
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1 rounded-full border border-border p-0.5">
            {POLICY_VERSIONS.map((p) => (
              <button
                key={p.key}
                onClick={() => setPolicyKey(p.key)}
                className={cn(
                  'flex items-center gap-1.5 rounded-full px-3 py-1 text-caption font-medium',
                  policyKey === p.key ? 'bg-accent-subtle text-accent-text' : 'text-text-tertiary',
                )}
              >
                <span className={cn('h-1.5 w-1.5 rounded-full', p.status === 'published' ? 'bg-success' : 'bg-text-tertiary')} />
                {p.label}
              </button>
            ))}
          </div>
          <button
            onClick={() => setShowAnalytics((v) => !v)}
            className={cn(
              'flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-caption font-medium',
              showAnalytics ? 'border-accent bg-accent-subtle text-accent-text' : 'border-border text-text-tertiary hover:text-text',
            )}
          >
            <PanelRight size={13} />
            Analytics
          </button>
        </div>
      </header>

      <div className="flex flex-1 overflow-hidden">
        {showAnalytics && <AnalyticsPanel className="w-[420px] shrink-0 overflow-hidden border-r border-border" onClose={() => setShowAnalytics(false)} />}
        <div className="flex-1 p-2">
          <FlowCanvas nodes={nodes} edges={edges} onNodeClick={setSelectedId} height="100%" />
        </div>
        {selectedNode && <InspectorPanel data={selectedNode.data} onClose={() => setSelectedId(null)} />}
      </div>
    </div>
  );
}
