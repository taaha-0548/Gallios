import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { DecisionTab } from './DecisionTab';
import { getMockCaseById } from '@/lib/mock/cases';

// A render test, not just data-layer tests: this is what confirms every
// Decision-tab section mounts for each shape of case, since curl can't verify
// a data-driven client page at all (see REDESIGN_NOTES.md Phase 3).
describe('DecisionTab', () => {
  it('renders the outcome, the path and every section for the reference case', () => {
    const caseDetail = getMockCaseById('APP-2026-00481')!; // Ahmed Raza, refer
    render(<DecisionTab caseDetail={caseDetail} onRecordDecision={vi.fn()} />);

    expect(screen.getByText('Refer to analyst')).toBeInTheDocument();
    expect(screen.getByText('How this recommendation was reached')).toBeInTheDocument();
    for (const heading of ['Why', 'Affordability', 'Policy rules', 'Record decision', 'Declared vs verified', 'Data sources']) {
      expect(screen.getByRole('heading', { name: heading })).toBeInTheDocument();
    }
  });

  it('shows the figures from the fixture, not typed-in ones', () => {
    const caseDetail = getMockCaseById('APP-2026-00481')!;
    render(<DecisionTab caseDetail={caseDetail} onRecordDecision={vi.fn()} />);
    expect(screen.getAllByText(`Rs ${caseDetail.decision!.recommendedAmountPKR.toLocaleString()}`).length).toBeGreaterThan(0);
    expect(screen.getByText(`Rs ${caseDetail.decision!.instalmentPKR.toLocaleString()}`)).toBeInTheDocument();
  });

  it('shows the decision form for a case with no decision recorded yet', () => {
    const undecided = getMockCaseById('APP-2026-00481')!;
    render(<DecisionTab caseDetail={undecided} onRecordDecision={vi.fn()} />);
    expect(screen.getAllByRole('radio').length).toBeGreaterThan(0);
  });

  it('shows who decided, and no form, once a decision is recorded', () => {
    const decided = getMockCaseById('APP-2026-00470')!; // Kashif Iqbal, already decided
    render(<DecisionTab caseDetail={decided} onRecordDecision={vi.fn()} />);
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Record decision' })).toBeInTheDocument();
  });

  it('shows the offers only when the case has counter-offers', () => {
    const withOffers = getMockCaseById('APP-2026-00481')!;
    const { unmount } = render(<DecisionTab caseDetail={withOffers} onRecordDecision={vi.fn()} />);
    expect(screen.getByText('Longer tenure')).toBeInTheDocument();
    unmount();

    const withoutOffers = getMockCaseById('APP-2026-00470')!;
    render(<DecisionTab caseDetail={withoutOffers} onRecordDecision={vi.fn()} />);
    expect(screen.queryByText('Longer tenure')).not.toBeInTheDocument();
  });

  it('stops the path at the policy step for a decline caused by a failed rule', () => {
    const declined = getMockCaseById('APP-2026-00455')!;
    render(<DecisionTab caseDetail={declined} onRecordDecision={vi.fn()} />);
    expect(screen.getAllByText('Not run')).toHaveLength(2);
  });
});
