import { AggregationService, FetchResultItem } from './aggregation.service';

describe('AggregationService', () => {
  let service: AggregationService;

  beforeEach(() => {
    service = new AggregationService();
  });

  it('should aggregate multi-wallet fragments and compute rollups correctly', () => {
    const results: FetchResultItem[] = [
      {
        domain: 'banking',
        institutionId: 'hbl',
        fragment: {
          schemaVersion: 1,
          domain: 'banking',
          institutionId: 'hbl',
          fetchedAt: '2026-08-03T12:00:00Z',
          holderStatus: { accountMatch: true, sharingAllowed: true, denialReason: null },
          features: {
            accounts: [{ currentBalance: 150000 }],
            monthlyIncomeEstimate: 300000,
            monthlyDebtService: 40000,
          },
        },
      },
      {
        domain: 'wallet',
        institutionId: 'jazzcash',
        fragment: {
          schemaVersion: 1,
          domain: 'wallet',
          institutionId: 'jazzcash',
          fetchedAt: '2026-08-03T12:00:00Z',
          holderStatus: { accountMatch: true, sharingAllowed: true, denialReason: null },
          features: {
            wallets: [{ avgBalance: 12000, avgMonthlyInflow: 50000, avgMonthlyOutflow: 45000 }],
          },
        },
      },
      {
        domain: 'wallet',
        institutionId: 'sadapay',
        fragment: {
          schemaVersion: 1,
          domain: 'wallet',
          institutionId: 'sadapay',
          fetchedAt: '2026-08-03T12:00:00Z',
          holderStatus: { accountMatch: true, sharingAllowed: true, denialReason: null },
          features: {
            wallets: [{ avgBalance: 8000, avgMonthlyInflow: 30000, avgMonthlyOutflow: 25000 }],
          },
        },
      },
      {
        domain: 'bureau',
        institutionId: 'datacheck',
        fragment: {
          schemaVersion: 1,
          domain: 'bureau',
          institutionId: 'datacheck',
          fetchedAt: '2026-08-03T12:00:00Z',
          holderStatus: { accountMatch: true, sharingAllowed: true, denialReason: null },
          features: { creditScore: 710 },
        },
      },
      {
        domain: 'telco',
        institutionId: 'jazz',
        fragment: {
          schemaVersion: 1,
          domain: 'telco',
          institutionId: 'jazz',
          fetchedAt: '2026-08-03T12:00:00Z',
          holderStatus: { accountMatch: true, sharingAllowed: true, denialReason: null },
          features: { tenureMonths: 36 },
        },
      },
    ];

    const aggregated = service.aggregate('bnpl', '42101-1234567-1', 'corr-123', results);

    expect(aggregated.degraded_domains).toEqual([]);
    expect(aggregated.subjectContext.subjectType).toBe('individual');
    
    // Check wallet aggregate rollup
    const walletAgg = aggregated.wallet as any;
    expect(walletAgg.institutions).toHaveLength(2);
    expect(walletAgg.rollup).toEqual({
      institutionCount: 2,
      totalAvgBalance: 20000,
      totalAvgMonthlyInflow: 80000,
      totalAvgMonthlyOutflow: 70000,
    });
  });

  it('should list domain in degraded_domains if holder status sharingAllowed is false', () => {
    const results: FetchResultItem[] = [
      {
        domain: 'banking',
        institutionId: 'hbl',
        fragment: {
          schemaVersion: 1,
          domain: 'banking',
          institutionId: 'hbl',
          fetchedAt: '2026-08-03T12:00:00Z',
          holderStatus: { accountMatch: true, sharingAllowed: false, denialReason: 'consent_failed' },
          features: {},
        },
      },
      {
        domain: 'bureau',
        institutionId: 'datacheck',
        fragment: {
          schemaVersion: 1,
          domain: 'bureau',
          institutionId: 'datacheck',
          fetchedAt: '2026-08-03T12:00:00Z',
          holderStatus: { accountMatch: true, sharingAllowed: true, denialReason: null },
          features: {},
        },
      },
      {
        domain: 'fbr',
        institutionId: 'fbr',
        fragment: {
          schemaVersion: 1,
          domain: 'fbr',
          institutionId: 'fbr',
          fetchedAt: '2026-08-03T12:00:00Z',
          holderStatus: { accountMatch: true, sharingAllowed: true, denialReason: null },
          features: {},
        },
      },
    ];

    const aggregated = service.aggregate('car_loan', '42101-1234567-1', 'corr-456', results);
    expect(aggregated.degraded_domains).toContain('banking');
  });

  it('should set subjectType to business when customerId starts with NTN-', () => {
    const results: FetchResultItem[] = [];
    const aggregated = service.aggregate('sme_lending', 'NTN-9876543-2', 'corr-789', results);
    expect(aggregated.subjectContext.subjectType).toBe('business');
  });
});
