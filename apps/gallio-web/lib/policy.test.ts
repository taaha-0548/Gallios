import { describe, it, expect } from 'vitest';
import { getScoreBand, SCORE_CUTOFF_LOW_RISK, SCORE_CUTOFF_MEDIUM_RISK, estimateNetDisbursement } from './policy';

describe('getScoreBand', () => {
  it('bands a score just below the medium-risk cutoff as high_risk', () => {
    expect(getScoreBand(SCORE_CUTOFF_MEDIUM_RISK - 1).key).toBe('high_risk');
  });

  it('bands the medium-risk cutoff itself as medium_risk', () => {
    expect(getScoreBand(SCORE_CUTOFF_MEDIUM_RISK).key).toBe('medium_risk');
  });

  it('bands a score just below the low-risk cutoff as medium_risk', () => {
    expect(getScoreBand(SCORE_CUTOFF_LOW_RISK - 1).key).toBe('medium_risk');
  });

  it('bands the low-risk cutoff itself as low_risk', () => {
    expect(getScoreBand(SCORE_CUTOFF_LOW_RISK).key).toBe('low_risk');
  });
});

describe('estimateNetDisbursement', () => {
  it('subtracts the processing fee and FED from the disbursed amount', () => {
    const { processingFee, fed, netDisbursement } = estimateNetDisbursement(1000000);
    expect(processingFee).toBeGreaterThan(0);
    expect(fed).toBeGreaterThan(0);
    expect(netDisbursement).toBe(1000000 - processingFee - fed);
  });
});
