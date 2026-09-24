import { createHmac } from 'crypto';
import {
  ReceiptVerifyError,
  verifyReceiptJwt,
} from './verify-receipt-jwt';

const SECRET = 'test-receipt-secret';

function sign(payload: Record<string, unknown>): string {
  const header = Buffer.from(
    JSON.stringify({ alg: 'HS256', typ: 'JWT' }),
  ).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = createHmac('sha256', SECRET)
    .update(`${header}.${body}`)
    .digest('base64url');
  return `${header}.${body}.${sig}`;
}

describe('verifyReceiptJwt', () => {
  it('accepts a valid unexpired token', () => {
    const token = sign({
      jti: 'j1',
      consentId: 'c1',
      customerId: '42101-1234567-1',
      institutionId: 'hbl',
      domain: 'banking',
      exp: Math.floor(Date.now() / 1000) + 600,
    });
    const claims = verifyReceiptJwt(token, SECRET);
    expect(claims.consentId).toBe('c1');
    expect(claims.institutionId).toBe('hbl');
  });

  it('returns expired for past exp', () => {
    const token = sign({
      jti: 'j1',
      consentId: 'c1',
      customerId: 'x',
      institutionId: 'hbl',
      domain: 'banking',
      exp: Math.floor(Date.now() / 1000) - 10,
    });
    expect(() => verifyReceiptJwt(token, SECRET)).toThrow(ReceiptVerifyError);
    try {
      verifyReceiptJwt(token, SECRET);
    } catch (e) {
      expect((e as ReceiptVerifyError).reason).toBe('expired');
    }
  });

  it('returns consent_missing for bad signature', () => {
    const token = sign({
      jti: 'j1',
      consentId: 'c1',
      customerId: 'x',
      institutionId: 'hbl',
      domain: 'banking',
      exp: Math.floor(Date.now() / 1000) + 600,
    });
    try {
      verifyReceiptJwt(token, 'other-secret');
      fail('expected throw');
    } catch (e) {
      expect((e as ReceiptVerifyError).reason).toBe('consent_missing');
    }
  });
});
