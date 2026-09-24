import { render, screen } from '@testing-library/react';
import { describe, it, expect, beforeEach } from 'vitest';
import { AppShell } from './AppShell';
import { setStaffSession, clearStaffSession } from '@/lib/session';

describe('AppShell', () => {
  beforeEach(() => {
    clearStaffSession();
    setStaffSession({
      accessToken: 'token-abc',
      staff: { id: 'staff-1', displayName: 'Aisha K.', role: 'underwriter' },
    });
  });

  it('renders the three nav items', () => {
    render(<AppShell><div>content</div></AppShell>);
    expect(screen.getByText('Applications')).toBeInTheDocument();
    expect(screen.getByText('New Application')).toBeInTheDocument();
    expect(screen.getByText('Settings')).toBeInTheDocument();
  });

  it('renders the logged-in staff display name', () => {
    render(<AppShell><div>content</div></AppShell>);
    expect(screen.getByText('Aisha K.')).toBeInTheDocument();
  });

  it('renders its children', () => {
    render(<AppShell><div>case page content</div></AppShell>);
    expect(screen.getByText('case page content')).toBeInTheDocument();
  });
});
