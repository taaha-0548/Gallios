// apps/gallio-web/components/RevokeConsentDialog.test.tsx
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { RevokeConsentDialog } from './RevokeConsentDialog';

describe('RevokeConsentDialog', () => {
  it('shows the honest KL-CONSENT-001 caveat copy', () => {
    render(<RevokeConsentDialog open onOpenChange={() => {}} onConfirm={() => {}} />);
    expect(
      screen.getByText(/data already fetched in roughly the last 30 minutes/i),
    ).toBeInTheDocument();
  });

  it('calls onConfirm when the confirm action is clicked', () => {
    const onConfirm = vi.fn();
    render(<RevokeConsentDialog open onOpenChange={() => {}} onConfirm={onConfirm} />);
    fireEvent.click(screen.getByRole('button', { name: /revoke consent/i }));
    expect(onConfirm).toHaveBeenCalled();
  });
});
