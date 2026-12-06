import { buildExportRequest } from '@gallio/export-to-features';
import type { ConnectorFetchRequest } from '@gallio/connector-contracts';

const req = (over: Partial<ConnectorFetchRequest>): ConnectorFetchRequest =>
  ({ customerId: '12018-3417105-5', domain: 'fbr', institutionId: 'fbr', useCase: 'car_loan', ...over }) as ConnectorFetchRequest;

describe('buildExportRequest', () => {
  it('looks an individual up by CNIC alone for FBR (a derived NTN never matches the seeded dashed NTN and 404s)', () => {
    const body = buildExportRequest(req({}));
    expect(body.cnic).toBe('12018-3417105-5');
    expect(body).not.toHaveProperty('ntn');
  });

  it('keeps business lookups on the registration number', () => {
    const body = buildExportRequest(req({ customerId: 'NTN-1234567-8' }));
    expect(body.brn).toBe('NTN-1234567-8');
    expect(body).not.toHaveProperty('cnic');
  });
});
