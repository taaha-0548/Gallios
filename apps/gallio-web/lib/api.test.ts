// apps/gallio-web/lib/api.test.ts
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { executeScoring } from './api';

describe('executeScoring', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends a consents[] array in the request body when provided', async () => {
    (fetch as any).mockResolvedValue({
      ok: true,
      json: async () => ({ correlationId: 'c-1', riskAssessment: {}, explanation: '', reason: '' }),
    });

    await executeScoring(
      'token',
      'car_loan',
      '42101-1234567-1',
      [{ domain: 'banking', institutionId: 'hbl' }],
      [{ consentId: 'cns-1', institutionId: 'hbl' }],
    );

    const [, requestInit] = (fetch as any).mock.calls[0];
    const body = JSON.parse(requestInit.body);
    expect(body.consents).toEqual([{ consentId: 'cns-1', institutionId: 'hbl' }]);
  });

  it('omits consents from the body when none are provided', async () => {
    (fetch as any).mockResolvedValue({
      ok: true,
      json: async () => ({ correlationId: 'c-1', riskAssessment: {}, explanation: '', reason: '' }),
    });

    await executeScoring('token', 'bnpl', '0300-1234567', [{ domain: 'wallet', institutionId: 'jazzcash' }]);

    const [, requestInit] = (fetch as any).mock.calls[0];
    const body = JSON.parse(requestInit.body);
    expect(body.consents).toBeUndefined();
  });
});
