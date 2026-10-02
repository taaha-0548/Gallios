// apps/gallio-web/components/flow/FlowCanvas.tsx — brief §5.4 canvas: dot
// grid, top-to-bottom auto-layout (dagre, see lib/flow/layout.ts), floating
// controls in a white pill (fit view, zoom out, zoom %, zoom in), pan with
// drag, zoom with ctrl/cmd+scroll only (brief) — ReactFlow's default
// `zoomOnScroll` would zoom on plain scroll, so this sets zoomActivationKeyCode.
'use client';

import { useMemo, useState } from 'react';
import { Background, BackgroundVariant, ReactFlow, ReactFlowProvider, useReactFlow, type Edge, type Node } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { Maximize2, Minus, Plus } from 'lucide-react';
import { FlowNode } from './FlowNode';
import { layoutFlow } from '@/lib/flow/layout';
import type { FlowNodeData } from '@/lib/flow/types';
import { usePrefersReducedMotion } from '@/lib/usePrefersReducedMotion';

const nodeTypes = { flowNode: FlowNode };

// Margin around the fitted graph, so the bottom row of nodes clears the
// floating zoom toolbar instead of sitting underneath it.
const FIT_PADDING = 0.15;

function FloatingControls() {
  const { zoomIn, zoomOut, fitView, getZoom } = useReactFlow();
  const [zoom, setZoom] = useState(100);
  const reducedMotion = usePrefersReducedMotion();
  const duration = reducedMotion ? 0 : 200;

  return (
    <div className="absolute bottom-4 left-4 z-10 flex items-center gap-1 rounded-full border border-border bg-surface px-1.5 py-1 shadow-float">
      <button onClick={() => fitView({ duration, padding: FIT_PADDING })} className="flex h-7 w-7 items-center justify-center rounded-full hover:bg-surface-muted" title="Fit view">
        <Maximize2 size={13} strokeWidth={1.75} />
      </button>
      <button
        onClick={() => {
          zoomOut({ duration });
          setTimeout(() => setZoom(Math.round(getZoom() * 100)), duration + 10);
        }}
        className="flex h-7 w-7 items-center justify-center rounded-full hover:bg-surface-muted"
        title="Zoom out"
      >
        <Minus size={13} strokeWidth={1.75} />
      </button>
      <span className="w-9 text-center text-caption tabular-nums text-text-tertiary">{zoom}%</span>
      <button
        onClick={() => {
          zoomIn({ duration });
          setTimeout(() => setZoom(Math.round(getZoom() * 100)), duration + 10);
        }}
        className="flex h-7 w-7 items-center justify-center rounded-full hover:bg-surface-muted"
        title="Zoom in"
      >
        <Plus size={13} strokeWidth={1.75} />
      </button>
    </div>
  );
}

export function FlowCanvas({
  nodes: rawNodes,
  edges,
  onNodeClick,
  height = 360,
}: {
  nodes: Node<FlowNodeData>[];
  edges: Edge[];
  onNodeClick?: (nodeId: string) => void;
  height?: number | string;
}) {
  const laidOutNodes = useMemo(() => layoutFlow(rawNodes, edges), [rawNodes, edges]);
  const reducedMotion = usePrefersReducedMotion();

  return (
    <div style={{ height }} className="relative overflow-hidden rounded-lg border border-border bg-canvas">
      <ReactFlowProvider>
        <ReactFlow
          nodes={laidOutNodes}
          edges={edges}
          nodeTypes={nodeTypes}
          onNodeClick={(_, node) => onNodeClick?.(node.id)}
          fitView
          fitViewOptions={{ duration: reducedMotion ? 0 : 200, padding: FIT_PADDING }}
          proOptions={{ hideAttribution: true }}
          panOnDrag
          zoomOnScroll={false}
          zoomOnPinch
          zoomActivationKeyCode={['Meta', 'Control']}
          minZoom={0.3}
          maxZoom={1.5}
          defaultEdgeOptions={{
            type: 'smoothstep',
            style: { stroke: 'var(--line)', strokeWidth: 1 },
            // Branch labels as white rounded pills (brief §5.4), not React
            // Flow's plain default label text.
            labelBgPadding: [8, 4],
            labelBgBorderRadius: 999,
            labelBgStyle: { fill: 'var(--surface)', stroke: 'var(--border)', strokeWidth: 1 },
            labelStyle: { fill: 'var(--text)', fontSize: 12, fontWeight: 500 },
          }}
        >
          <Background variant={BackgroundVariant.Dots} gap={16} size={1} color="var(--canvas-dots)" />
          <FloatingControls />
        </ReactFlow>
      </ReactFlowProvider>
    </div>
  );
}
