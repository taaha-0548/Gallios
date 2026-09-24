import type { ConnectorFetchRequest } from '@gallio/connector-contracts';
import { createHmac } from 'crypto';
import { HolderHttpClient } from './holder-http.client';
import type { RegistryService } from '../registry/registry.service';

const SECRET = 'change-me-consent-receipt-local-only';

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

describe('HolderHttpClient banking consent gate', () => {
  const registry = {
    resolve: jest.fn().mockReturnValue({
      baseUrl: 'http://bank.example',
      exportPath: '/api/export',
      apiKey: 'test-key',
    }),
  } as unknown as RegistryService;

  const client = new HolderHttpClient(registry);

  const baseReq: ConnectorFetchRequest = {
    correlationId: 'c',
    customerId: '42101-1234567-1',
    domain: 'banking',
    institutionId: 'hbl',
    useCase: 'bnpl',
  };

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('returns consent_missing without calling export when receipt is absent', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch');
    const fragment = await client.fetchHolder(baseReq);
    expect(fragment.holderStatus.sharingAllowed).toBe(false);
    expect(fragment.holderStatus.denialReason).toBe('consent_missing');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('returns expired for an expired receipt', async () => {
    const token = sign({
      jti: 'j',
      consentId: 'c1',
      customerId: baseReq.customerId,
      institutionId: 'hbl',
      domain: 'banking',
      exp: Math.floor(Date.now() / 1000) - 30,
    });
    const fragment = await client.fetchHolder({
      ...baseReq,
      consentReceipt: token,
    });
    expect(fragment.holderStatus.denialReason).toBe('expired');
  });

  it('forwards x-consent-receipt on a valid token', async () => {
    const token = sign({
      jti: 'j',
      consentId: 'c1',
      customerId: baseReq.customerId,
      institutionId: 'hbl',
      domain: 'banking',
      exp: Math.floor(Date.now() / 1000) + 600,
    });
    jest.spyOn(global, 'fetch').mockResolvedValue({
      status: 201,
      ok: true,
      text: async () => JSON.stringify({ provider_id: 'BANK001', identity: {} }),
    } as Response);

    const fragment = await client.fetchHolder({
      ...baseReq,
      consentReceipt: token,
    });
    expect(fragment.holderStatus.sharingAllowed).toBe(true);
    const [, init] = (global.fetch as jest.Mock).mock.calls[0];
    expect(init.headers['x-consent-receipt']).toBe(token);
  });
});
