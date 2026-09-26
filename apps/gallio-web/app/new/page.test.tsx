import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import NewApplicationPage from './page';

// A render test — curl against the dev server can't verify a client-state
// wizard like this at all (see REDESIGN_NOTES.md Phase 3's note on curl's
// limits with data-driven pages).
describe('New application intake flow', () => {
  it('renders step 1 with Urdu sub-labels by default', () => {
    render(<NewApplicationPage />);
    expect(screen.getByText('Applicant & segment')).toBeInTheDocument();
    expect(screen.getByText('Full name')).toBeInTheDocument();
    expect(screen.getByText('پورا نام')).toBeInTheDocument();
  });

  it('blocks moving to step 2 until required step-1 fields are valid', () => {
    render(<NewApplicationPage />);
    fireEvent.click(screen.getByText('Continue'));
    // Still on step 1 — the CNIC format error should now show.
    expect(screen.getByText('Applicant & segment')).toBeInTheDocument();
    expect(screen.getByText(/Enter the applicant/)).toBeInTheDocument();
  });

  it('disables tenure options beyond the max allowed for the selected segment', () => {
    render(<NewApplicationPage />);
    // Default segment is new_to_bank (max 36 months) — jump straight to step 6.
    fireEvent.click(screen.getByText('6. Financing request'));
    const sixtyMonthOption = screen.getByText('60 mo');
    expect(sixtyMonthOption).toBeDisabled();
    const thirtySixMonthOption = screen.getByText('36 mo');
    expect(thirtySixMonthOption).not.toBeDisabled();
  });
});
