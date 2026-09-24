import { HttpAiCoreClient } from './http-ai-core.client';
import { StubAiCoreClient } from './stub-ai-core.client';
import type { AggregatedData } from '@gallio/connector-contracts';

describe('StubAiCoreClient', () => {
  let stubClient: StubAiCoreClient;

  beforeEach(() => {
    stubClient = new StubAiCoreClient();
  });

  it('should return deterministic risk assessment for BNPL', async () => {
    const dummyData: AggregatedData = {
      schemaVersion: 1,
      correlationId: 'test-corr',
      useCase: 'bnpl',
      fetchedAt: '2026-08-03T12:00:00Z',
      subjectContext: { customerId: 'c1', subjectType: 'individual' },
      degraded_domains: [],
    };

    const res = await stubClient.score('bnpl', dummyData);
    expect(res.reason).toBe('stub_golden_mode');
    expect(res.riskAssessment.riskSegment).toBe('medium_risk');
    expect(res.riskAssessment.recommendedCreditLimit).toBe(75000);
  });
});

describe('HttpAiCoreClient', () => {
  let client: HttpAiCoreClient;

  beforeEach(() => {
    client = new HttpAiCoreClient();
  });

  it('should make POST request to AI Core URL and parse response', async () => {
    const mockScore = {
      riskAssessment: { creditScore: 740, riskSegment: 'low_risk' },
      explanation: 'Good cashflow',
      reason: 'model_assessment',
    };

    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => mockScore,
    });

    const dummyData: AggregatedData = {
      schemaVersion: 1,
      correlationId: 'test-corr-2',
      useCase: 'bnpl',
      fetchedAt: '2026-08-03T12:00:00Z',
      subjectContext: { customerId: 'c2', subjectType: 'individual' },
      degraded_domains: [],
    };

    const res = await client.score('bnpl', dummyData);
    expect(res).toEqual(mockScore);
    expect(global.fetch).toHaveBeenCalledWith(
      expect.stringContaining('/internal/score'),
      expect.objectContaining({
        method: 'POST',
      }),
    );
  });
});
