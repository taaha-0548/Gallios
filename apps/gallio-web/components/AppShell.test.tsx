import { render, screen, within } from '@testing-library/react';
import { describe, it, expect, beforeEach } from 'vitest';
import { AppShell } from './AppShell';
import { setStaffSession, clearStaffSession } from '@/lib/session';

// The shell moved from a labelled sidebar to an icon rail (brief §4) — nav
// items are icon buttons identified by aria-label/title, not visible text,
// and the signed-in staff member is an avatar-initials button rather than
// a visible name (the full name only appears inside its dropdown menu).
// Phones get a bottom tab bar and a top-bar account button as well, and jsdom
// applies no CSS, so both layouts render: these tests look inside the rail.
const rail = () => within(screen.getByRole('complementary'));

describe('AppShell', () => {
  beforeEach(() => {
    clearStaffSession();
    setStaffSession({
      accessToken: 'token-abc',
      staff: { id: 'staff-1', displayName: 'Aisha K.', role: 'underwriter' },
    });
  });

  it('renders every icon-rail item', () => {
    render(<AppShell><div>content</div></AppShell>);
    for (const label of ['Home', 'Queue', 'New application', 'Decision flow', 'Analytics', 'Consents']) {
      expect(rail().getByLabelText(label)).toBeInTheDocument();
    }
  });

  it('renders the signed-in staff member as an initials avatar', () => {
    render(<AppShell><div>content</div></AppShell>);
    const trigger = rail().getByLabelText('Account menu');
    expect(trigger).toBeInTheDocument();
    expect(trigger).toHaveTextContent('AK');
  });

  it('renders its children', () => {
    render(<AppShell><div>case page content</div></AppShell>);
    expect(screen.getByText('case page content')).toBeInTheDocument();
  });
});
