import { render, screen, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, it, expect } from 'vitest';
import NewApplicationPage from './page';

// A render test — curl against the dev server can't verify a client-state
// wizard like this at all (see REDESIGN_NOTES.md Phase 3's note on curl's
// limits with data-driven pages).
// The page refreshes the queue's cached cases after a submit, so it needs a query client.
function renderPage() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <NewApplicationPage />
    </QueryClientProvider>,
  );
}

describe('New application intake flow', () => {
  it('renders the applicant step with Urdu sub-labels by default', () => {
    renderPage();
    fireEvent.click(screen.getByText('2. Applicant & segment'));
    expect(screen.getByRole('heading', { name: 'Applicant & segment' })).toBeInTheDocument();
    expect(screen.getByText('Full name')).toBeInTheDocument();
    expect(screen.getByText('پورا نام')).toBeInTheDocument();
  });

  it('blocks moving to step 2 until a loan product is chosen', () => {
    renderPage();
    fireEvent.click(screen.getByText('Continue'));
    // Still on step 1, now saying what is missing.
    expect(screen.getByRole('heading', { name: 'What is the loan for?' })).toBeInTheDocument();
    expect(screen.getByText('Choose what the loan is for.')).toBeInTheDocument();
  });

  it('disables tenure options beyond the max allowed for the selected segment', () => {
    renderPage();
    // The default segment is new_to_bank (max 36 months); a car loan offers up to 84.
    fireEvent.click(screen.getByRole('radio', { name: /^Car loan/ }));
    fireEvent.click(screen.getByText('7. Financing request'));
    expect(screen.getByRole('button', { name: '5 yr' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '3 yr' })).not.toBeDisabled();
  });
});
