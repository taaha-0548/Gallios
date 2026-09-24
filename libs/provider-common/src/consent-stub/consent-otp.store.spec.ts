import { ConsentOtpStore, MAX_OTP_ATTEMPTS, STUB_OTP } from './consent-otp.store';

describe('ConsentOtpStore', () => {
  it('accepts the stub OTP', () => {
    const store = new ConsentOtpStore();
    store.start('c1', '42101-1234567-1');
    expect(store.submit('c1', STUB_OTP)).toEqual({ ok: true });
  });

  it('locks after too many wrong attempts', () => {
    const store = new ConsentOtpStore();
    store.start('c1', 'x');
    for (let i = 0; i < MAX_OTP_ATTEMPTS - 1; i++) {
      const r = store.submit('c1', '111111');
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.locked).toBe(false);
    }
    const last = store.submit('c1', '111111');
    expect(last).toEqual({ ok: false, locked: true, remaining: 0 });
    expect(store.submit('c1', STUB_OTP)).toEqual({
      ok: false,
      locked: true,
      remaining: 0,
    });
  });
});
