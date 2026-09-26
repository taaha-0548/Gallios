import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { DecisionTab } from './DecisionTab';
import { getMockCaseById } from '@/lib/mock/cases';

// A render test, not just the data-layer test in buildCaseFlowGraph.test.ts
// — this is what actually confirms every Decision-tab component (including
// the React Flow canvas) mounts without crashing, since curl can't verify a
// data-driven client page at all (see REDESIGN_NOTES.md Phase 3).
describe('DecisionTab', () => {
  it('renders every section for a fully-decided case without crashing', () => {
    const caseDetail = getMockCaseById('APP-2026-00470')!; // Kashif Iqbal — clean approve, already decided
    render(<DecisionTab caseDetail={caseDetail} onRecordDecision={vi.fn()} />);
    expect(screen.getByText('Decision trace')).toBeInTheDocument();
    expect(screen.getByText('Score placement')).toBeInTheDocument();
  });

  it('renders the analyst action panel only for a case with no decision recorded yet', () => {
    const undecided = getMockCaseById('APP-2026-00481')!; // Ahmed Raza — referred, not yet decided
    render(<DecisionTab caseDetail={undecided} onRecordDecision={vi.fn()} />);
    expect(screen.getByText('Analyst decision')).toBeInTheDocument();
  });

  it('does not render the analyst action panel once a decision is already recorded', () => {
    const decided = getMockCaseById('APP-2026-00470')!;
    render(<DecisionTab caseDetail={decided} onRecordDecision={vi.fn()} />);
    expect(screen.queryByText('Analyst decision')).not.toBeInTheDocument();
  });

  it('shows counter-offer cards only when the case actually has counter-offers', () => {
    const withOffers = getMockCaseById('APP-2026-00481')!;
    render(<DecisionTab caseDetail={withOffers} onRecordDecision={vi.fn()} />);
    expect(screen.getAllByText('Use this offer').length).toBe(withOffers.decision!.counterOffers.length);
  });
});
