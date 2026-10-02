// apps/gallio-web/lib/decisionView.ts — view-model helpers for the Decision
// tab. Each one prefers data a case carries explicitly (the approved
// APP-2026-00481 fixture does) and otherwise derives the answer from fields
// every case already has, so the tab works for all 12 cases without anyone
// hand-writing a path, source list or offer breakdown for each. Nothing here
// invents figures: derived values come from policy checks, verifications,
// consents, the score band and the counter-offers that already exist.
import { SBP_DBR_GUIDANCE_LIMIT, computeDbrRatio, getScoreBand } from './policy';
import type {
  CaseDetail,
  DataSourceItem,
  DbrBreakdown,
  Decision,
  DecisionPathNode,
  ProvenanceItem,
  RecommendationKey,
} from './types/case';

export type OutcomeTone = 'success' | 'warning' | 'danger';

export const OUTCOME_META: Record<
  RecommendationKey,
  { label: string; shortLabel: string; tone: OutcomeTone; takenLane: 'top' | 'bottom'; untakenLabel: string }
> = {
  approve: { label: 'Approve', shortLabel: 'Approve', tone: 'success', takenLane: 'top', untakenLabel: 'Refer or decline' },
  approve_with_changes: {
    label: 'Approve with a counter-offer',
    shortLabel: 'Counter-offer',
    tone: 'success',
    takenLane: 'bottom',
    untakenLabel: 'Approve as requested',
  },
  refer: { label: 'Refer to analyst', shortLabel: 'Refer', tone: 'warning', takenLane: 'bottom', untakenLabel: 'Approve as requested' },
  decline: { label: 'Decline', shortLabel: 'Decline', tone: 'danger', takenLane: 'bottom', untakenLabel: 'Approve as requested' },
};

export const DECIDED_META: Record<NonNullable<Decision['decidedAction']>, { label: string; tone: OutcomeTone }> = {
  approve: { label: 'Approved', tone: 'success' },
  refer: { label: 'Referred to credit committee', tone: 'warning' },
  decline: { label: 'Declined', tone: 'danger' },
};

/**
 * What an analyst decided, once they have. Cases decided before the
 * decidedAction field existed (the original fixtures) fall back to the
 * system's own recommendation, which is what those decisions followed.
 */
export function getDecidedMeta(decision: Decision): { label: string; tone: OutcomeTone } | null {
  if (!decision.decidedAt) return null;
  const action =
    decision.decidedAction ??
    (decision.recommendation === 'decline' ? 'decline' : decision.recommendation === 'refer' ? 'refer' : 'approve');
  return DECIDED_META[action];
}

/** "Policy v1.3" whether the stored version is "v1.3" or already "Policy 2026-09". */
export function policyLabel(version: string): string {
  return /^policy\b/i.test(version) ? version : `Policy ${version}`;
}

/** Just the version, without a leading "Policy". */
export function policyVersionOnly(version: string): string {
  return version.replace(/^policy\s+/i, '');
}

/** Index of the "Split" (policy) node in a derived path — where a hard policy failure ends the run. */
const POLICY_NODE_INDEX = 2;

export function getDecisionPath(c: CaseDetail): { nodes: DecisionPathNode[]; stoppedAtIndex?: number } {
  const decision = c.decision;
  if (!decision) return { nodes: [] };
  if (decision.decisionPath) return { nodes: decision.decisionPath, stoppedAtIndex: decision.pathStoppedAtIndex };

  const granted = c.consents.filter((k) => k.status === 'granted').length;
  const dataComplete = granted === c.consents.length && c.degradedDomains.length === 0;
  const mismatches = decision.verifications.filter((v) => v.result === 'mismatch' || v.result === 'undisclosed').length;
  const failedRules = decision.policyChecks.filter((p) => p.result === 'fail');
  const dbrOver = decision.dbr.dbrRatio > SBP_DBR_GUIDANCE_LIMIT;
  const band = decision.scoreBand;

  const nodes: DecisionPathNode[] = [
    {
      category: 'data',
      label: 'Data',
      title: 'Consented data',
      resultLine: `${granted} of ${c.consents.length} sources granted`,
      status: dataComplete ? 'success' : 'warning',
    },
    {
      category: 'check',
      label: 'Verification',
      title: 'Declared vs verified',
      resultLine: mismatches > 0 ? `${mismatches} ${mismatches === 1 ? 'mismatch' : 'mismatches'}` : 'Everything matches',
      status: mismatches > 0 ? 'warning' : 'success',
    },
    {
      category: 'split',
      label: 'Policy',
      title: 'Policy rules',
      resultLine: failedRules.length > 0 ? `${failedRules.length} ${failedRules.length === 1 ? 'rule' : 'rules'} failed` : 'All rules pass',
      status: failedRules.length > 0 ? 'danger' : 'success',
    },
    {
      category: 'calc',
      label: 'Calculation',
      title: 'Affordability',
      resultLine: `Debt burden ${(decision.dbr.dbrRatio * 100).toFixed(1)}% at requested`,
      status: dbrOver ? 'warning' : 'success',
    },
    {
      category: 'model',
      label: 'Model',
      title: decision.modelVersion,
      resultLine: `Score ${band.score}, ${getScoreBand(band.score).label.toLowerCase().replace(' zone', '')} band`,
      status: band.band === 'approve' ? 'success' : band.band === 'refer' ? 'warning' : 'danger',
    },
  ];

  // A decline that comes from a failed policy rule never reaches the model:
  // the run ends at the policy node and later nodes read "Not run".
  if (decision.recommendation === 'decline' && failedRules.length > 0) {
    return {
      nodes: nodes.map((n, i) => (i > POLICY_NODE_INDEX ? { ...n, resultLine: 'Not run', status: 'neutral' as const } : n)),
      stoppedAtIndex: POLICY_NODE_INDEX,
    };
  }
  return { nodes };
}

/** Debt burden if the recommended offer is taken, or null when it would equal the request (nothing to compare). */
export function getOfferDbr(decision: Decision): DbrBreakdown | null {
  if (decision.dbrAtOffer) return decision.dbrAtOffer;
  const offer = decision.counterOffers.find((o) => o.recommended);
  if (!offer || offer.instalmentPKR === decision.dbr.newInstalmentPKR) return null;
  const withOffer = { ...decision.dbr, newInstalmentPKR: offer.instalmentPKR };
  return { ...withOffer, dbrRatio: computeDbrRatio(withOffer) };
}

export function getDataSources(c: CaseDetail): DataSourceItem[] {
  if (c.decision?.dataSources) return c.decision.dataSources;
  return c.consents.map((k) => ({
    name: k.institutionName,
    coveragePeriod: '',
    authorityNote:
      k.status === 'granted'
        ? `Consent granted ${k.grantedAt ? new Date(k.grantedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : ''}`.trim()
        : `Consent ${k.status}`,
    used: k.status === 'granted',
  }));
}

export function getProvenance(decision: Decision): ProvenanceItem[] {
  return decision.provenance ?? [
    { label: 'Policy', value: policyVersionOnly(decision.policyVersion) },
    { label: 'Model', value: decision.modelVersion },
  ];
}

export function isOverLimit(dbrRatio: number): boolean {
  return dbrRatio > SBP_DBR_GUIDANCE_LIMIT;
}
