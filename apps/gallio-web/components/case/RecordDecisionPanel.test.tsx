import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { RecordDecisionPanel } from './RecordDecisionPanel';
import { getMockCaseById } from '@/lib/mock/cases';

// Ahmed Raza: the system recommends "refer", with a recommended offer and a
// longer-tenure alternative that both pass policy.
const referDecision = () => getMockCaseById('APP-2026-00481')!.decision!;

describe('RecordDecisionPanel', () => {
  it('starts on the recommended offer and asks for no override reason yet', () => {
    render(<RecordDecisionPanel decision={referDecision()} onRecord={vi.fn()} />);
    expect(screen.getByRole('radio', { name: /Approve offer/ })).toBeChecked();
    expect(screen.queryByLabelText(/differs from the recommendation/)).not.toBeInTheDocument();
  });

  it('lets the button label follow the choice', () => {
    render(<RecordDecisionPanel decision={referDecision()} onRecord={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Record approval' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('radio', { name: /Refer to credit committee/ }));
    expect(screen.getByRole('button', { name: 'Record referral' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('radio', { name: /Decline/ }));
    expect(screen.getByRole('button', { name: 'Record decline' })).toBeInTheDocument();
  });

  it('needs no reason to follow the recommendation', () => {
    const onRecord = vi.fn();
    render(<RecordDecisionPanel decision={referDecision()} onRecord={onRecord} />);

    fireEvent.click(screen.getByRole('radio', { name: /Refer to credit committee/ }));
    expect(screen.queryByLabelText(/differs from the recommendation/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Record referral' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument(); // straight to confirmation
  });

  it('requires a reason to go against the recommendation, and records it once confirmed', () => {
    const onRecord = vi.fn();
    render(<RecordDecisionPanel decision={referDecision()} onRecord={onRecord} />);

    // Choosing something other than "refer" shows the reason field.
    fireEvent.click(screen.getByRole('radio', { name: /Approve longer tenure/ }));
    const reason = screen.getByLabelText(/differs from the recommendation/);

    // Submitting without one is refused and nothing opens.
    fireEvent.click(screen.getByRole('button', { name: 'Record approval' }));
    expect(screen.getByText('Enter a reason to continue.')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(onRecord).not.toHaveBeenCalled();

    // With a reason it asks for confirmation, then records.
    fireEvent.change(reason, { target: { value: 'Applicant confirmed the card by phone.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Record approval' }));
    const dialog = screen.getByRole('dialog');
    expect(onRecord).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Record approval' }));
    expect(onRecord).toHaveBeenCalledTimes(1);
    expect(onRecord.mock.calls[0][0]).toMatchObject({
      action: 'approve_counter_offer',
      overrideReason: 'Applicant confirmed the card by phone.',
    });
    expect(onRecord.mock.calls[0][0].offer.tenureMonths).toBe(48);
  });

  it('always requires a reason to decline', () => {
    render(<RecordDecisionPanel decision={referDecision()} onRecord={vi.fn()} />);
    fireEvent.click(screen.getByRole('radio', { name: /Decline/ }));
    expect(screen.getByLabelText('Reason for declining')).toBeInTheDocument();
  });

  it('shows who decided instead of the form once a decision is recorded', () => {
    const decided = { ...referDecision(), decidedAt: '2026-09-27T10:00:00+05:00', decidedBy: 'Aisha K.', decidedAction: 'approve' as const };
    render(<RecordDecisionPanel decision={decided} onRecord={vi.fn()} />);
    expect(screen.getByText('Approved by Aisha K.')).toBeInTheDocument();
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
  });

  it('ends the sentence with one full stop after a name that does not end in one', () => {
    const decided = { ...referDecision(), decidedAt: '2026-09-27T10:00:00+05:00', decidedBy: 'Aisha Khan', decidedAction: 'approve' as const };
    render(<RecordDecisionPanel decision={decided} onRecord={vi.fn()} />);
    expect(screen.getByText('Approved by Aisha Khan.')).toBeInTheDocument();
  });
});
