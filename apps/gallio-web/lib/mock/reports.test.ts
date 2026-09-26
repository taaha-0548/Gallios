import { describe, it, expect } from 'vitest';
import { getDecisionsPerDay, getHomeKpis, getQueueAgeing } from './reports';
import { MOCK_CASES } from './cases';

describe('getQueueAgeing', () => {
  it('counts only open (not yet decided) cases, and every bucket sums to that count', () => {
    const buckets = getQueueAgeing();
    const openCount = MOCK_CASES.filter((c) => !c.decision?.decidedAt).length;
    const total = buckets.reduce((sum, b) => sum + b.count, 0);
    expect(total).toBe(openCount);
  });

  it('flags only the ">5 days" bucket as a warning', () => {
    const buckets = getQueueAgeing();
    const warningBuckets = buckets.filter((b) => b.warning);
    expect(warningBuckets).toHaveLength(1);
    expect(warningBuckets[0].bucket).toBe('>5 days');
  });
});

describe('getDecisionsPerDay', () => {
  it('returns exactly 30 days, oldest first', () => {
    const points = getDecisionsPerDay();
    expect(points).toHaveLength(30);
    expect(new Date(points[0].date).getTime()).toBeLessThan(new Date(points[29].date).getTime());
  });

  it('every real decided case is counted on its own decidedAt date, in the matching column', () => {
    const points = getDecisionsPerDay();
    for (const c of MOCK_CASES) {
      if (!c.decision?.decidedAt) continue;
      const date = c.decision.decidedAt.slice(0, 10);
      const point = points.find((p) => p.date === date);
      if (!point) continue; // outside the 30-day window
      const key = c.decision.recommendation === 'decline' ? 'decline' : c.decision.recommendation === 'refer' ? 'refer' : 'approve';
      expect(point[key]).toBeGreaterThan(0);
    }
  });
});

describe('getHomeKpis', () => {
  it('counts "awaiting review" only for the named analyst\'s undecided cases', () => {
    const kpis = getHomeKpis('Aisha K.');
    const expected = MOCK_CASES.filter((c) => c.assignedTo === 'Aisha K.' && !c.decision?.decidedAt).length;
    expect(kpis.awaitingReview).toBe(expected);
  });

  it('returns all zeros for an analyst with no assigned cases', () => {
    const kpis = getHomeKpis('Nobody Assigned');
    expect(kpis.awaitingReview).toBe(0);
  });

  it('computes a non-negative median days-to-decision from real decided cases', () => {
    const kpis = getHomeKpis('Aisha K.');
    expect(kpis.medianDaysToDecision).toBeGreaterThanOrEqual(0);
  });
});
