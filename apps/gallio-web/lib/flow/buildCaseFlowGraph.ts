// apps/gallio-web/lib/flow/buildCaseFlowGraph.ts — derives the case's own
// decision trace (brief §7.4 #2) from real CaseDetail fields: Application
// checks -> Consented data (one node per institution) -> Verification ->
// Policy rules (split) -> Affordability -> Risk model -> Recommendation.
// Every result line and inspector field below comes from the case's actual
// data — nothing here is invented per-case, only the graph shape (which
// steps exist and in what order) is a fixed template.
import type { Edge, Node } from '@xyflow/react';
import type { CaseDetail } from '@/lib/types/case';
import type { FlowNodeData } from './types';

function statusFor(pass: boolean | null): FlowNodeData['status'] {
  if (pass === null) return 'neutral';
  return pass ? 'success' : 'danger';
}

export function buildCaseFlowGraph(caseDetail: CaseDetail): { nodes: Node<FlowNodeData>[]; edges: Edge[] } {
  const { decision, consents, checklist } = caseDetail;
  const nodes: Node<FlowNodeData>[] = [];
  const edges: Edge[] = [];

  const appComplete = checklist.find((c) => c.key === 'application')?.state === 'done';
  nodes.push({
    id: 'application',
    type: 'flowNode',
    position: { x: 0, y: 0 },
    data: {
      category: 'check',
      typeLabel: 'Verification check',
      title: 'Application checks',
      resultLine: appComplete ? 'Complete' : 'Incomplete',
      status: statusFor(appComplete),
      onPath: true,
      result: [{ label: 'Status', value: appComplete ? 'Complete' : 'Incomplete' }],
      inspectData: [{ section: 'Request', fields: [{ label: 'Application ID', value: caseDetail.id, mono: true }] }],
      explanation: 'Confirms the application form was submitted with every required field before any data is fetched.',
    },
  });

  const consentNodeIds: string[] = [];
  for (const c of consents) {
    const id = `consent-${c.institutionId}`;
    consentNodeIds.push(id);
    nodes.push({
      id,
      type: 'flowNode',
      position: { x: 0, y: 0 },
      data: {
        category: 'data',
        typeLabel: 'Data source',
        title: `Pull ${c.institutionName} data`,
        resultLine: c.status === 'granted' ? 'Received' : c.status,
        status: c.status === 'granted' ? 'success' : c.status === 'pending' ? 'info' : 'danger',
        onPath: true,
        result: [
          { label: 'Institution', value: c.institutionName },
          { label: 'Domain', value: c.domain },
          { label: 'Consent status', value: c.status },
        ],
        inspectData: [
          {
            section: 'Request',
            fields: [
              { label: 'Institution ID', value: c.institutionId, mono: true },
              { label: 'Domain', value: c.domain, mono: true, required: true },
            ],
          },
          {
            section: 'Response',
            fields: [{ label: 'Consent', value: c.status }, { label: 'Granted at', value: c.grantedAt ?? 'Not yet' }],
          },
        ],
        explanation: `Fetches consented data from ${c.institutionName} via the connector — required before verification can run.`,
      },
    });
    edges.push({ id: `e-application-${id}`, source: 'application', target: id });
  }

  if (!decision) {
    return { nodes, edges };
  }

  const verificationOk = decision.verifications.every((v) => v.result === 'match' || v.result === 'mismatch_within_tolerance');
  nodes.push({
    id: 'verification',
    type: 'flowNode',
    position: { x: 0, y: 0 },
    data: {
      category: 'check',
      typeLabel: 'Verification check',
      title: 'Verify declared data',
      resultLine: `${decision.verifications.filter((v) => v.result === 'match').length} of ${decision.verifications.length} items match`,
      status: statusFor(verificationOk),
      onPath: true,
      result: decision.verifications.map((v) => ({ label: v.item, value: v.result })),
      inspectData: [
        {
          section: 'Declared vs verified',
          fields: decision.verifications.map((v) => ({ label: v.item, value: `${v.declaredValue} → ${v.verifiedValue}` })),
        },
      ],
      explanation: 'Compares every declared figure against the consented data received.',
    },
  });
  for (const id of consentNodeIds) edges.push({ id: `e-${id}-verification`, source: id, target: 'verification' });
  if (consentNodeIds.length === 0) edges.push({ id: 'e-application-verification', source: 'application', target: 'verification' });

  const passedChecks = decision.policyChecks.filter((c) => c.result === 'pass').length;
  const allPassed = decision.policyChecks.every((c) => c.result !== 'fail');
  nodes.push({
    id: 'policy',
    type: 'flowNode',
    position: { x: 0, y: 0 },
    data: {
      category: 'split',
      typeLabel: 'Policy rule',
      title: 'Policy checks',
      resultLine: `${passedChecks} of ${decision.policyChecks.length} rules passed`,
      status: statusFor(allPassed),
      onPath: true,
      result: decision.policyChecks.map((c) => ({ label: c.rule, value: c.result })),
      inspectData: [{ section: 'Rules', fields: decision.policyChecks.map((c) => ({ label: c.rule, value: `${c.applicantValue} vs ${c.limit}` })) }],
      explanation: 'Every policy rule this product enforces, evaluated against the applicant’s verified data.',
    },
  });
  edges.push({ id: 'e-verification-policy', source: 'verification', target: 'policy' });

  const dbrOk = decision.dbr.dbrRatio <= 0.4;
  nodes.push({
    id: 'affordability',
    type: 'flowNode',
    position: { x: 0, y: 0 },
    data: {
      category: 'calc',
      typeLabel: 'Calculation',
      title: 'Calculate debt burden',
      resultLine: `Debt burden ${(decision.dbr.dbrRatio * 100).toFixed(1)}%`,
      status: dbrOk ? 'success' : 'warning',
      onPath: true,
      result: [
        { label: 'Net income', value: `Rs ${decision.dbr.netIncomePKR.toLocaleString()}` },
        { label: 'Debt burden', value: `${(decision.dbr.dbrRatio * 100).toFixed(1)}%` },
      ],
      inspectData: [
        {
          section: 'Inputs',
          fields: [
            { label: 'bank.net_income', value: decision.dbr.netIncomePKR.toLocaleString(), mono: true },
            { label: 'bureau.existing_instalments', value: decision.dbr.existingInstalmentsPKR.toLocaleString(), mono: true },
          ],
        },
      ],
      explanation: 'Sums existing obligations and the new instalment against verified net income.',
    },
  });
  edges.push({ id: 'e-policy-affordability', source: 'policy', target: 'affordability' });

  nodes.push({
    id: 'model',
    type: 'flowNode',
    position: { x: 0, y: 0 },
    data: {
      category: 'model',
      typeLabel: 'Model',
      title: decision.modelVersion,
      resultLine: `Score ${decision.scoreBand.score}`,
      status: decision.scoreBand.band === 'approve' ? 'success' : decision.scoreBand.band === 'refer' ? 'warning' : 'danger',
      onPath: true,
      result: [{ label: 'Score', value: String(decision.scoreBand.score) }, { label: 'Band', value: decision.scoreBand.band }],
      inspectData: [{ section: 'Model', fields: [{ label: 'model.version', value: decision.modelVersion, mono: true }] }],
      explanation: 'The credit model produces a score from 300-900 based on verified income, exposure and history.',
    },
  });
  edges.push({ id: 'e-affordability-model', source: 'affordability', target: 'model' });

  nodes.push({
    id: 'recommendation',
    type: 'flowNode',
    position: { x: 0, y: 0 },
    data: {
      category: 'outcome',
      typeLabel: 'Outcome',
      title: 'Recommendation',
      resultLine: decision.recommendation,
      status: decision.recommendation === 'decline' ? 'danger' : decision.recommendation === 'refer' ? 'warning' : 'success',
      onPath: true,
      result: [{ label: 'Recommendation', value: decision.recommendation }],
      inspectData: [],
      explanation: decision.summary,
    },
  });
  edges.push({ id: 'e-model-recommendation', source: 'model', target: 'recommendation' });

  return { nodes, edges };
}
