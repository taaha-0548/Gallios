import { describe, it, expect } from 'vitest';
import { buildCaseFlowGraph } from './buildCaseFlowGraph';
import { getMockCaseById, MOCK_CASES } from '@/lib/mock/cases';

describe('buildCaseFlowGraph', () => {
  it('builds one data-source node per consent, wired from the application node', () => {
    const caseDetail = getMockCaseById('APP-2026-00481')!;
    const { nodes, edges } = buildCaseFlowGraph(caseDetail);
    const consentNodes = nodes.filter((n) => n.data.category === 'data');
    expect(consentNodes).toHaveLength(caseDetail.consents.length);
    for (const consentNode of consentNodes) {
      expect(edges.some((e) => e.source === 'application' && e.target === consentNode.id)).toBe(true);
    }
  });

  it('ends in a recommendation node whose result matches the real decision', () => {
    const caseDetail = getMockCaseById('APP-2026-00481')!;
    const { nodes } = buildCaseFlowGraph(caseDetail);
    const recNode = nodes.find((n) => n.id === 'recommendation');
    expect(recNode?.data.resultLine).toBe(caseDetail.decision!.recommendation);
  });

  it('never crashes on a case with no decision yet (awaiting consent)', () => {
    const noDecisionCase = MOCK_CASES.find((c) => !c.decision)!;
    expect(() => buildCaseFlowGraph(noDecisionCase)).not.toThrow();
    const { nodes } = buildCaseFlowGraph(noDecisionCase);
    expect(nodes.find((n) => n.id === 'recommendation')).toBeUndefined();
  });

  it('produces a connected graph — every non-root node has at least one incoming edge', () => {
    for (const c of MOCK_CASES.filter((c) => c.decision)) {
      const { nodes, edges } = buildCaseFlowGraph(c);
      for (const node of nodes) {
        if (node.id === 'application') continue;
        expect(edges.some((e) => e.target === node.id), `${node.id} in case ${c.id} has no incoming edge`).toBe(true);
      }
    }
  });

  it('marks every real policy check as pass/fail derived from the case, not a fixed template', () => {
    const declined = getMockCaseById('APP-2026-00455')!; // Tariq Mahmood — decline, eCIB overdue
    const { nodes } = buildCaseFlowGraph(declined);
    const policyNode = nodes.find((n) => n.id === 'policy')!;
    expect(policyNode.data.status).toBe('danger');
    expect(policyNode.data.resultLine).toContain('of');
  });
});
