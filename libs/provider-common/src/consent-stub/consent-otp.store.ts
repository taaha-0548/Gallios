/**
 * THIS IS A STUB.
 *
 * Real bank authorization (OTP SMS, push notification, redirect login, etc.)
 * is defined by whichever bank we eventually pair with. Do not treat this
 * contract as final. Gallios does not send production OTP/SMS.
 */

export const STUB_OTP = '000000';
export const MAX_OTP_ATTEMPTS = 3;

export interface StubOtpSession {
  consentId: string;
  customerId: string;
  attempts: number;
  locked: boolean;
}

export class ConsentOtpStore {
  private readonly sessions = new Map<string, StubOtpSession>();

  start(consentId: string, customerId: string): StubOtpSession {
    const session: StubOtpSession = {
      consentId,
      customerId,
      attempts: 0,
      locked: false,
    };
    this.sessions.set(consentId, session);
    return session;
  }

  get(consentId: string): StubOtpSession | undefined {
    return this.sessions.get(consentId);
  }

  /**
   * Verify stub OTP. Wrong codes increment attempts; lock after MAX_OTP_ATTEMPTS.
   * Does not callback platform — the controller does that.
   */
  submit(
    consentId: string,
    otp: string,
  ): { ok: true } | { ok: false; locked: boolean; remaining: number } {
    const session = this.sessions.get(consentId);
    if (!session) {
      return { ok: false, locked: true, remaining: 0 };
    }
    if (session.locked) {
      return { ok: false, locked: true, remaining: 0 };
    }
    if (otp === STUB_OTP) {
      return { ok: true };
    }
    session.attempts += 1;
    if (session.attempts >= MAX_OTP_ATTEMPTS) {
      session.locked = true;
      return { ok: false, locked: true, remaining: 0 };
    }
    return {
      ok: false,
      locked: false,
      remaining: MAX_OTP_ATTEMPTS - session.attempts,
    };
  }
}
