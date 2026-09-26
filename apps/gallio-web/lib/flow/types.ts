// apps/gallio-web/lib/flow/types.ts — shared node/edge data shapes for the
// decision-flow canvas (brief §5.4). Used by both the case flow (this file)
// and, in Phase 6, the aggregate policy flow — same node/edge vocabulary,
// different data source.
export type FlowNodeCategory = 'data' | 'calc' | 'split' | 'model' | 'check' | 'manual' | 'outcome';
export type FlowNodeStatus = 'success' | 'warning' | 'danger' | 'info' | 'neutral' | 'running';

export interface FlowInspectorField {
  label: string;
  value: string;
  mono?: boolean;
  required?: boolean;
}

export interface FlowNodeData {
  category: FlowNodeCategory;
  typeLabel: string;
  title: string;
  resultLine?: string;
  status: FlowNodeStatus;
  onPath: boolean;
  result: FlowInspectorField[];
  inspectData: { section: string; fields: FlowInspectorField[] }[];
  explanation: string;
  [key: string]: unknown;
}

export interface FlowEdgeData {
  branchLabel?: string;
  sharePct?: number;
  onPath?: boolean;
  [key: string]: unknown;
}
