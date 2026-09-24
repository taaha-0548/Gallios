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
});
