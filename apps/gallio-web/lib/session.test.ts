// apps/gallio-web/lib/session.test.ts
import { describe, it, expect, beforeEach } from 'vitest';
import { getStaffSession, setStaffSession, clearStaffSession } from './session';

describe('session store', () => {
  beforeEach(() => {
    clearStaffSession();
    sessionStorage.clear();
    document.cookie = 'gallio.hasSession=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT';
  });

  it('returns null when no session has been set', () => {
    expect(getStaffSession()).toBeNull();
  });

  it('returns the session that was just set', () => {
    const session = {
      accessToken: 'token-abc',
      staff: { id: 'staff-1', displayName: 'Aisha K.', role: 'underwriter' as const },
    };
    setStaffSession(session);
    expect(getStaffSession()).toEqual(session);
  });

  it('persists the session to sessionStorage so a page reload can rehydrate it', () => {
    const session = {
      accessToken: 'token-abc',
      staff: { id: 'staff-1', displayName: 'Aisha K.', role: 'underwriter' as const },
    };
    setStaffSession(session);
    expect(JSON.parse(sessionStorage.getItem('gallio.staffSession')!)).toEqual(session);
  });

  it('clears both the in-memory and sessionStorage copies', () => {
    setStaffSession({
      accessToken: 'token-abc',
      staff: { id: 'staff-1', displayName: 'Aisha K.', role: 'underwriter' as const },
    });
    clearStaffSession();
    expect(getStaffSession()).toBeNull();
    expect(sessionStorage.getItem('gallio.staffSession')).toBeNull();
  });

  it('sets a gallio.hasSession=1 cookie hint so middleware can detect a session without reading sessionStorage', () => {
    setStaffSession({
      accessToken: 'token-abc',
      staff: { id: 'staff-1', displayName: 'Aisha K.', role: 'underwriter' as const },
    });
    expect(document.cookie).toContain('gallio.hasSession=1');
  });

  it('clears the gallio.hasSession cookie hint so middleware redirects to login again', () => {
    setStaffSession({
      accessToken: 'token-abc',
      staff: { id: 'staff-1', displayName: 'Aisha K.', role: 'underwriter' as const },
    });
    expect(document.cookie).toContain('gallio.hasSession=1');

    clearStaffSession();
    expect(document.cookie).not.toContain('gallio.hasSession=1');
  });
});
