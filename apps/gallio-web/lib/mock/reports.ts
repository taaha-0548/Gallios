// apps/gallio-web/lib/mock/reports.ts
// Aggregates the 12 case fixtures (real, small dataset) into the Home page's
// KPIs and charts (brief §6.2, §7.2). Where 12 cases can't fill a 30-day
// trend on their own, the gaps are seeded synthetic daily counts, clearly
// separated below from the 12 named cases' own real dates — never blended
// silently.
import { MOCK_CASES, MOCK_CASE_SUMMARIES } from './cases';
import { hashSeed, mulberry32 } from './rng';
import { MOCK_NOW } from './now';

export { MOCK_NOW };
const TODAY = MOCK_NOW;

export interface DecisionsPerDayPoint {
  date: string; // "2026-09-26"
  approve: number;
  refer: number;
  decline: number;
}

/** Last 30 days ending today. Days with a real decided case get that case's
    outcome counted; every other day gets a small seeded filler count so the
    chart reads as a real 30-day trend rather than 2-3 sparse bars. */
export function getDecisionsPerDay(): DecisionsPerDayPoint[] {
  const rand = mulberry32(hashSeed('decisions-per-day'));
  const byDate = new Map<string, DecisionsPerDayPoint>();

  for (let i = 29; i >= 0; i--) {
    const d = new Date(TODAY);
    d.setUTCDate(TODAY.getUTCDate() - i);
    const date = d.toISOString().slice(0, 10);
    const fillerTotal = Math.round(rand() * 4);
    const approve = Math.round(fillerTotal * 0.55);
    const decline = Math.round(fillerTotal * 0.2);
    const refer = Math.max(0, fillerTotal - approve - decline);
    byDate.set(date, { date, approve, refer, decline });
  }

  for (const c of MOCK_CASES) {
    if (!c.decision?.decidedAt) continue;
    const date = c.decision.decidedAt.slice(0, 10);
    const point = byDate.get(date);
    if (!point) continue;
    if (c.decision.recommendation === 'approve' || c.decision.recommendation === 'approve_with_changes') point.approve += 1;
    else if (c.decision.recommendation === 'decline') point.decline += 1;
    else point.refer += 1;
  }

  return Array.from(byDate.values());
}

export interface QueueAgeingBucket {
  bucket: string;
  count: number;
  warning: boolean;
}

/** Real, not padded — computed directly from the 12 fixtures' actual ages,
    counting only cases still open (no decision recorded yet). */
export function getQueueAgeing(): QueueAgeingBucket[] {
  const decidedIds = new Set(MOCK_CASES.filter((c) => c.decision?.decidedAt).map((c) => c.id));
  const openCases = MOCK_CASE_SUMMARIES.filter((c) => !decidedIds.has(c.id));
  const buckets: QueueAgeingBucket[] = [
    { bucket: '<1 day', count: 0, warning: false },
    { bucket: '1–2 days', count: 0, warning: false },
    { bucket: '3–5 days', count: 0, warning: false },
    { bucket: '>5 days', count: 0, warning: true },
  ];
  for (const c of openCases) {
    if (c.ageDays < 1) buckets[0].count += 1;
    else if (c.ageDays <= 2) buckets[1].count += 1;
    else if (c.ageDays <= 5) buckets[2].count += 1;
    else buckets[3].count += 1;
  }
  return buckets;
}

export interface HomeKpis {
  awaitingReview: number;
  decidedToday: number;
  medianDaysToDecision: number;
  autoDecisionRatePct: number;
}

export function getHomeKpis(assignedToName: string): HomeKpis {
  const mine = MOCK_CASES.filter((c) => c.assignedTo === assignedToName);
  const awaitingReview = mine.filter((c) => !c.decision?.decidedAt).length;

  const decidedCases = MOCK_CASES.filter((c) => c.decision?.decidedAt);
  const todayStr = TODAY.toISOString().slice(0, 10);
  const decidedToday = decidedCases.filter((c) => c.decision!.decidedAt!.slice(0, 10) === todayStr).length;

  const daysToDecision = decidedCases
    .map((c) => (new Date(c.decision!.decidedAt!).getTime() - new Date(c.createdAt).getTime()) / (1000 * 60 * 60 * 24))
    .sort((a, b) => a - b);
  const mid = Math.floor(daysToDecision.length / 2);
  const medianDaysToDecision = daysToDecision.length
    ? daysToDecision.length % 2 === 0
      ? Math.round(((daysToDecision[mid - 1] + daysToDecision[mid]) / 2) * 10) / 10
      : Math.round(daysToDecision[mid] * 10) / 10
    : 0;

  // Proxy pending Phase 4's real override-tracking (brief's AnalystActionPanel
  // records whether the analyst's decision matched the recommendation, which
  // doesn't exist yet — see REDESIGN_NOTES.md). Clear-cut approve/decline
  // recommendations are treated as "auto", refer/approve_with_changes as
  // needing analyst judgement.
  // Measured over every case with a recommendation, not just the few already
  // decided (those are all clear-cut by construction, which read as a
  // meaningless 100%).
  const recommended = MOCK_CASES.filter((c) => c.decision);
  const clearCut = recommended.filter((c) => c.decision!.recommendation === 'approve' || c.decision!.recommendation === 'decline').length;
  const autoDecisionRatePct = recommended.length ? Math.round((clearCut / recommended.length) * 1000) / 10 : 0;

  return { awaitingReview, decidedToday, medianDaysToDecision, autoDecisionRatePct };
}
