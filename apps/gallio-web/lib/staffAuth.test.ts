// apps/gallio-web/lib/staffAuth.test.ts
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { staffLogin } from './staffAuth';

describe('staffLogin', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
    // These cover the live sign-in. Mock mode, the default, never calls the backend.
    vi.stubEnv('NEXT_PUBLIC_DATA_SOURCE', 'live');
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('posts credentials to /v1/staff-auth/login and returns the session', async () => {
    (fetch as any).mockResolvedValue({
      ok: true,
      json: async () => ({
        accessToken: 'token-abc',
        expiresIn: 28800,
        staff: { id: 'staff-1', displayName: 'Aisha K.', role: 'underwriter' },
      }),
    });

    const session = await staffLogin('aisha.k@gallio.dev', 'dev-staff-password');

    expect(fetch).toHaveBeenCalledWith(
      expect.stringContaining('/v1/staff-auth/login'),
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ email: 'aisha.k@gallio.dev', password: 'dev-staff-password' }),
      }),
    );
    expect(session).toEqual({
      accessToken: 'token-abc',
      staff: { id: 'staff-1', displayName: 'Aisha K.', role: 'underwriter' },
    });
  });

  it('throws with a plain message on invalid credentials', async () => {
    (fetch as any).mockResolvedValue({ ok: false, status: 401 });
    await expect(staffLogin('aisha.k@gallio.dev', 'wrong')).rejects.toThrow('Invalid email or password');
  });
});
