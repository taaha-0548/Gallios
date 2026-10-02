// apps/gallio-web/lib/flow/buildPolicyFlowGraph.ts — the aggregate policy
// canvas (brief §5.4 "policy flow": "the whole decision policy with traffic
// percentages across all applications"), as opposed to buildCaseFlowGraph's
// one-case path. Branch percentages come from lib/mock/backtest.ts's real
// computation over the 12 mock fixtures under the given policy version —
// not invented figures.
import type { Edge, Node } from '@xyflow/react';
import { runBacktest, type BacktestResult } from '@/lib/mock/backtest';
import type { PolicyVersion } from '@/lib/policy';
import type { FlowNodeData } from './types';

function node(id: string, data: FlowNodeData): Node<FlowNodeData> {
  return { id, type: 'flowNode', position: { x: 0, y: 0 }, data };
}

export function buildPolicyFlowGraph(policy: PolicyVersion): { nodes: Node<FlowNodeData>[]; edges: Edge[]; backtest: BacktestResult } {
  const backtest = runBacktest(policy);
  const total = backtest.totalCount || 1;
  const pct = (n: number) => `${Math.round((n / total) * 1000) / 10}%`;

  const nodes: Node<FlowNodeData>[] = [
    node('application', {
      category: 'check',
      typeLabel: 'Verification check',
      title: 'Application checks',
      status: 'neutral',
      onPath: true,
      result: [],
      inspectData: [],
      explanation: 'Confirms the application form was submitted with every required field.',
    }),
    node('banking', {
      category: 'data',
      typeLabel: 'Data source',
      title: 'Banking',
      status: 'neutral',
      onPath: true,
      result: [],
      inspectData: [],
      explanation: 'Consented bank statement data.',
    }),
    node('bureau', {
      category: 'data',
      typeLabel: 'Data source',
      title: 'Credit bureau',
      status: 'neutral',
      onPath: true,
      result: [],
      inspectData: [],
      explanation: 'DataCheck Bureau report.',
    }),
    node('verification', {
      category: 'check',
      typeLabel: 'Verification check',
      title: 'Verify declared data',
      status: 'neutral',
      onPath: true,
      result: [],
      inspectData: [],
      explanation: 'Compares declared figures against consented data.',
    }),
    node('policy', {
      category: 'split',
      typeLabel: 'Policy rule',
      title: 'Policy checks',
      status: 'neutral',
      onPath: true,
      result: [],
      inspectData: [],
      explanation: `Hard-stop and guidance rules, SBP debt-burden guidance ${(policy.dbrGuidanceLimit * 100).toFixed(0)}%.`,
    }),
    node('affordability', {
      category: 'calc',
      typeLabel: 'Calculation',
      title: 'Calculate debt burden',
      status: 'neutral',
      onPath: true,
      result: [],
      inspectData: [],
      explanation: 'Existing obligations plus the new instalment against verified net income.',
    }),
    node('model', {
      category: 'model',
      typeLabel: 'Model',
      title: policy.label,
      resultLine: `Cutoffs ${policy.scoreCutoffMediumRisk} / ${policy.scoreCutoffLowRisk}`,
      status: 'neutral',
      onPath: true,
      result: [
        { label: 'Approve cutoff', value: `≥ ${policy.scoreCutoffLowRisk}` },
        { label: 'Refer cutoff', value: `≥ ${policy.scoreCutoffMediumRisk}` },
      ],
      inspectData: [],
      explanation: 'The credit model score, banded by this policy version’s cutoffs.',
    }),
    node('out-approve', {
      category: 'outcome',
      typeLabel: 'Outcome',
      title: 'Approve',
      resultLine: `${backtest.approveCount} ${backtest.approveCount === 1 ? 'application' : 'applications'}`,
      status: 'success',
      onPath: true,
      result: [],
      inspectData: [],
      explanation: 'Score at or above the approve cutoff.',
    }),
    node('out-refer', {
      category: 'outcome',
      typeLabel: 'Outcome',
      title: 'Refer',
      resultLine: `${backtest.referCount} ${backtest.referCount === 1 ? 'application' : 'applications'}`,
      status: 'warning',
      onPath: true,
      result: [],
      inspectData: [],
      explanation: 'Score between the refer and approve cutoffs.',
    }),
    node('out-decline', {
      category: 'outcome',
      typeLabel: 'Outcome',
      title: 'Decline',
      resultLine: `${backtest.declineCount} ${backtest.declineCount === 1 ? 'application' : 'applications'}`,
      status: 'danger',
      onPath: true,
      result: [],
      inspectData: [],
      explanation: 'Score below the refer cutoff, or a hard-stop rule failed.',
    }),
  ];

  const edges: Edge[] = [
    { id: 'e-app-banking', source: 'application', target: 'banking' },
    { id: 'e-app-bureau', source: 'application', target: 'bureau' },
    { id: 'e-banking-verification', source: 'banking', target: 'verification' },
    { id: 'e-bureau-verification', source: 'bureau', target: 'verification' },
    { id: 'e-verification-policy', source: 'verification', target: 'policy' },
    { id: 'e-policy-affordability', source: 'policy', target: 'affordability' },
    { id: 'e-affordability-model', source: 'affordability', target: 'model' },
    { id: 'e-model-approve', source: 'model', target: 'out-approve', label: `Approve ${pct(backtest.approveCount)}`, style: { stroke: 'var(--success)' } },
    { id: 'e-model-refer', source: 'model', target: 'out-refer', label: `Refer ${pct(backtest.referCount)}`, style: { stroke: 'var(--warning)' } },
    { id: 'e-model-decline', source: 'model', target: 'out-decline', label: `Decline ${pct(backtest.declineCount)}`, style: { stroke: 'var(--danger)' } },
  ];

  return { nodes, edges, backtest };
}
