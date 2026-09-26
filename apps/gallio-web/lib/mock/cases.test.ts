import { describe, it, expect } from 'vitest';
import { MOCK_CASES, MOCK_CASE_SUMMARIES, getMockCaseById, caseDetailToSummary } from './cases';

// A reserved NADRA region (999xx) can never be issued to a real person —
// see lib/mock/identities.ts and mock/README.md "Synthetic identifiers".
// This is a hard requirement, not a style preference: these fixtures get
// demoed to actual bankers, and a plausible-looking real CNIC in a hackathon
// deck is exactly the kind of thing that gets a repository reported (see the
// git history for why this convention exists at all).
const RESERVED_CNIC_REGION = /^999\d\d-\d{7}-\d$/;

describe('MOCK_CASES', () => {
  it('has 12 fixtures', () => {
    expect(MOCK_CASES).toHaveLength(12);
  });

  it('gives every case a unique ID', () => {
    const ids = MOCK_CASES.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('never uses a real, issuable CNIC region for any applicant', () => {
    for (const c of MOCK_CASES) {
      expect(c.applicant.cnicFull, `${c.id}'s CNIC is not in the reserved region`).toMatch(RESERVED_CNIC_REGION);
    }
  });

  it('masks every applicant CNIC consistently with the full value', () => {
    for (const c of MOCK_CASES) {
      const [region, , check] = c.applicant.cnicFull.split('-');
      expect(c.applicant.cnicMasked).toBe(`${region}-•••••••-${check}`);
    }
  });

  it('covers every recommendation type across the 12 cases (demo needs all four)', () => {
    const recs = new Set(MOCK_CASES.map((c) => c.decision?.recommendation).filter(Boolean));
    expect(recs).toEqual(new Set(['approve', 'approve_with_changes', 'refer', 'decline']));
  });

  it('covers every segment across the 12 cases', () => {
    const segments = new Set(MOCK_CASES.map((c) => c.segment));
    expect(segments).toEqual(new Set(['corporate', 'cross_sell', 'new_to_bank', 'hnw']));
  });

  it('includes at least one degraded-domain case (brief §8 degraded-data state)', () => {
    expect(MOCK_CASES.some((c) => c.degradedDomains.length > 0)).toBe(true);
  });

  it('includes at least one undisclosed-facility exposure mismatch (brief §7.4 ExposureReconciliation)', () => {
    expect(MOCK_CASES.some((c) => c.decision?.exposureMatches.some((m) => !m.matched))).toBe(true);
  });

  it('gives every decline case a hard-stop policy check that actually failed', () => {
    for (const c of MOCK_CASES.filter((c) => c.decision?.recommendation === 'decline')) {
      expect(c.decision!.policyChecks.some((row) => row.result === 'fail')).toBe(true);
    }
  });
});

describe('caseDetailToSummary', () => {
  it('derives checklistProgress.done from items actually marked done', () => {
    const c = getMockCaseById('APP-2026-00481')!;
    const summary = caseDetailToSummary(c);
    const expectedDone = c.checklist.filter((i) => i.state === 'done').length;
    expect(summary.checklistProgress.done).toBe(expectedDone);
  });

  it('matches MOCK_CASE_SUMMARIES 1:1 with MOCK_CASES by id', () => {
    expect(MOCK_CASE_SUMMARIES.map((s) => s.id).sort()).toEqual(MOCK_CASES.map((c) => c.id).sort());
  });
});

describe('getMockCaseById', () => {
  it('returns undefined for an unknown id rather than throwing', () => {
    expect(getMockCaseById('APP-9999-99999')).toBeUndefined();
  });
});
