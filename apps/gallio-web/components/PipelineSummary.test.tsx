// apps/gallio-web/components/PipelineSummary.test.tsx
import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { PipelineSummary, reviewReasonLabel } from './PipelineSummary';
import RiskDashboard from './RiskDashboard';
import { VerifyBadge } from './VerifyBadge';
import type { ScoringResponse } from '@/lib/api';
import type { VerifyResult } from '@/lib/audit';

const pipeline = {
  status: 'manual_review' as const,
  traceId: '58abe0ccc95240b7a44bc2bf0155e873',
  manualReviewRequired: true,
  manualReviewReasons: ['APPLICATION_VELOCITY', 'SOURCE_UNAVAILABLE:telco'],
  dataQualityScore: 0.92,
  complianceFlags: ['APPLICATION_VELOCITY'],
  auditHeadHash: 'a'.repeat(64),
};

describe('PipelineSummary', () => {
  it('shows the manual-review banner with readable reasons', () => {
    render(<PipelineSummary pipeline={pipeline} correlationId="58abe0cc-c952-40b7-a44b-c2bf0155e873" />);
    expect(screen.getByRole('alert')).toHaveTextContent('Manual review required');
    expect(screen.getByText(/Too many applications from this customer/)).toBeInTheDocument();
    expect(screen.getByText(/Data source unavailable: telco/)).toBeInTheDocument();
  });

  it('shows the trace id with a copy button and links to the audit trail', () => {
    render(<PipelineSummary pipeline={pipeline} correlationId="58abe0cc-c952-40b7-a44b-c2bf0155e873" />);
    expect(screen.getByTestId('trace-id')).toHaveTextContent(pipeline.traceId);
    expect(screen.getByRole('button', { name: 'Copy trace ID' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Audit trail/ })).toHaveAttribute(
      'href',
      '/audit/58abe0cc-c952-40b7-a44b-c2bf0155e873',
    );
  });

  it('has no banner when no review is needed', () => {
    render(
      <PipelineSummary
        pipeline={{ ...pipeline, status: 'completed', manualReviewRequired: false, manualReviewReasons: [] }}
        correlationId="c"
      />,
    );
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('labels unknown codes verbatim', () => {
    expect(reviewReasonLabel('SOMETHING_NEW')).toBe('SOMETHING_NEW');
  });
});

describe('RiskDashboard with a pipeline summary', () => {
  const data = {
    correlationId: '58abe0cc-c952-40b7-a44b-c2bf0155e873',
    riskAssessment: { creditScore: 900, riskSegment: 'low_risk', flags: [], debtBurdenRatio: 0.38 },
    explanation: 'ok',
    reason: 'ml_model_assessment',
    pipeline,
  } as unknown as ScoringResponse;

  it('does not present a manual-review case as approved', () => {
    render(<RiskDashboard data={data} useCase="car_loan" />);
    expect(screen.queryByText('Low risk — approved')).not.toBeInTheDocument();
    expect(screen.getByText(/Manual review \(model: low risk — approved\)/)).toBeInTheDocument();
  });
});

describe('VerifyBadge', () => {
  const base: VerifyResult = {
    event_id: 'e',
    sequence: 1,
    event_type: 'SCORE_ISSUED',
    status: 'verified',
    valid: true,
    reason: null,
    checks: { row_integrity: true, chain_link: true, merkle_proof: true, onchain: true },
    anchored: true,
    mode: 'batch',
    batch_id: 'b',
    tx_hash: '0x1',
    block_number: 1,
    anchored_at: null,
  };

  it('is green when verified on-chain', () => {
    render(<VerifyBadge result={base} />);
    expect(screen.getByText('Verified on-chain')).toBeInTheDocument();
  });

  it('is red with the reason and the on-chain alert on mismatch', () => {
    render(
      <VerifyBadge
        result={{
          ...base,
          status: 'mismatch',
          valid: false,
          reason: 'row_fields_modified',
          alert: { alert_id: 'a', status: 'raised', tx_hash: '0x2', block_number: 2 },
        }}
      />,
    );
    expect(screen.getByText('Mismatch')).toBeInTheDocument();
    expect(screen.getByText('row fields modified')).toBeInTheDocument();
    expect(screen.getByText('Tamper alert published on-chain')).toBeInTheDocument();
  });
});
