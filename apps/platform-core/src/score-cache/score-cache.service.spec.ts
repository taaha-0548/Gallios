import { ScoreCacheService } from './score-cache.service';
import type { AggregatedData } from '@gallio/connector-contracts';

describe('ScoreCacheService', () => {
  let service: ScoreCacheService;

  beforeEach(() => {
    service = new ScoreCacheService();
  });

  it('should produce identical hash regardless of input key ordering in aggregatedData', () => {
    const data1: AggregatedData = {
      schemaVersion: 1,
      correlationId: 'corr-1',
      useCase: 'bnpl',
      fetchedAt: '2026-08-03T12:00:00Z',
      subjectContext: { customerId: '123', subjectType: 'individual' },
      degraded_domains: [],
      banking: { a: 1, b: 2 },
    };

    const data2: AggregatedData = {
      banking: { b: 2, a: 1 },
      degraded_domains: [],
      subjectContext: { subjectType: 'individual', customerId: '123' },
      fetchedAt: '2026-08-03T12:00:00Z',
      useCase: 'bnpl',
      correlationId: 'corr-1',
      schemaVersion: 1,
    };

    const hash1 = service.hash('bnpl', data1);
    const hash2 = service.hash('bnpl', data2);

    expect(hash1).toBe(hash2);
    expect(typeof hash1).toBe('string');
    expect(hash1.length).toBe(64); // SHA-256 hex length
  });

  it('should return null on cache GET when REDIS_URL is unconfigured', async () => {
    const res = await service.get('dummy-hash');
    expect(res).toBeNull();
  });

  describe('scoring engine', () => {
    const data: AggregatedData = {
      schemaVersion: 1,
      correlationId: 'c',
      useCase: 'car_loan',
      fetchedAt: '2026-08-03T12:00:00Z',
      subjectContext: { customerId: '123', subjectType: 'individual' },
      degraded_domains: [],
    };
    const original = process.env.SCORING_ENGINE;
    afterEach(() => {
      if (original === undefined) delete process.env.SCORING_ENGINE;
      else process.env.SCORING_ENGINE = original;
    });

    it('keys the cache by the active scoring engine, so flipping it never serves scores from the other engine', () => {
      process.env.SCORING_ENGINE = 'ml';
      const ml = service.hash('car_loan', data);
      process.env.SCORING_ENGINE = 'rules';
      const rules = service.hash('car_loan', data);
      expect(ml).not.toBe(rules);
      process.env.SCORING_ENGINE = 'ml';
      expect(service.hash('car_loan', data)).toBe(ml);
    });

    it('does not cache a fallback that happened only because the model errored (it is temporary)', async () => {
      const set = jest.fn().mockResolvedValue('OK');
      (service as unknown as { redis: unknown }).redis = { set };
      const base = { explanation: '', reason: 'rules_fallback' };
      await service.set('k1', { ...base, riskAssessment: { scoringEngine: 'rules_fallback', engineNote: 'ml_error:FileNotFoundError' } });
      expect(set).not.toHaveBeenCalled();
      // a fallback for an out-of-range input is deterministic, so it is cached like any other score
      await service.set('k2', { ...base, riskAssessment: { scoringEngine: 'rules_fallback', engineNote: 'input_outside_training_range:credit_utilization' } });
      await service.set('k3', { ...base, riskAssessment: { scoringEngine: 'ml' } });
      expect(set).toHaveBeenCalledTimes(2);
    });
  });
});
