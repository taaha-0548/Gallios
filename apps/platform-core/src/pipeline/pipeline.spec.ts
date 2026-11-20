import { BadRequestException, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import { ScoringOrchestratorService, toPublicResponse } from '../scoring/scoring-orchestrator.service';
import { ConnectionsValidatorService } from '../connections/connections-validator.service';
import { ConnectorStubHttpClient } from '../connectors/connector-stub.client';
import { AggregationService } from '../aggregation/aggregation.service';
import { ScoreCacheService } from '../score-cache/score-cache.service';
import { StubAiCoreClient } from '../ai-core/stub-ai-core.client';
import type { AuditLogService } from '../audit-log/audit-log.service';
import type { ConsentService } from '../consent/consent.service';
import type { CrewPipelineClient, PipelineResult } from './crew-pipeline.client';
import { InternalTokenGuard } from './internal-token.guard';

const CORRELATION = '3f2b6d4e-8a1c-4f7e-9b2d-1c3e5a7b9d0f';

function result(overrides: Partial<PipelineResult> = {}): PipelineResult {
  return {
    application_id: CORRELATION,
    trace_id: CORRELATION.replace(/-/g, ''),
    status: 'completed',
    use_case: 'bnpl',
    riskAssessment: { creditScore: 742, riskSegment: 'low_risk' },
    explanation: 'Low risk.',
    reason: 'model_assessment',
    halt_code: null,
    halt_message: null,
    manual_review_reasons: [],
    data_quality_score: 1,
    compliance_flags: [],
    feature_schema_version: 'pf-1.0',
    steps: [],
    audit_head_hash: 'a'.repeat(64),
    duration_ms: 120,
    ...overrides,
  };
}

describe('toPublicResponse', () => {
  it('maps a completed run onto the unchanged public contract plus pipeline summary', () => {
    const res = toPublicResponse(CORRELATION, result());
    expect(res).toMatchObject({
      correlationId: CORRELATION,
      riskAssessment: { creditScore: 742 },
      reason: 'model_assessment',
      pipeline: { status: 'completed', traceId: CORRELATION.replace(/-/g, ''), manualReviewRequired: false },
    });
  });

  it('flags manual review but still returns the score', () => {
    const res = toPublicResponse(
      CORRELATION,
      result({ status: 'manual_review', manual_review_reasons: ['SOURCE_UNAVAILABLE:telco'] }),
    );
    expect(res.riskAssessment).toEqual({ creditScore: 742, riskSegment: 'low_risk' });
    expect(res.pipeline).toMatchObject({ manualReviewRequired: true, manualReviewReasons: ['SOURCE_UNAVAILABLE:telco'] });
  });

  it('turns a consent halt into the same 400 CONSENT_REQUIRED the legacy path raises', () => {
    expect(() =>
      toPublicResponse(CORRELATION, result({ status: 'halted', halt_code: 'CONSENT_REQUIRED', halt_message: 'revoked', riskAssessment: null })),
    ).toThrow(BadRequestException);
  });

  it('turns a compliance hard stop into a declined decision', () => {
    const res = toPublicResponse(
      CORRELATION,
      result({ status: 'halted', halt_code: 'SANCTIONS_HIT', riskAssessment: null, explanation: null, reason: null }),
    );
    expect(res.riskAssessment).toEqual({ riskSegment: 'declined', flags: ['sanctions_hit'] });
    expect(res.reason).toBe('sanctions_hit');
  });

  it('turns a failed run into 503', () => {
    expect(() => toPublicResponse(CORRELATION, result({ status: 'failed', halt_code: 'AI_CORE_TIMEOUT' }))).toThrow(
      ServiceUnavailableException,
    );
  });
});

describe('ScoringOrchestratorService (PIPELINE_MODE=crew)', () => {
  const env = process.env.PIPELINE_MODE;
  afterEach(() => {
    process.env.PIPELINE_MODE = env;
  });

  function build(crew: Partial<CrewPipelineClient>) {
    const audit = { log: jest.fn().mockResolvedValue(null) } as unknown as AuditLogService;
    const consent = { assertBankingReceipts: jest.fn() } as unknown as ConsentService;
    const connector = new ConnectorStubHttpClient();
    jest.spyOn(connector, 'fetch');
    const svc = new ScoringOrchestratorService(
      new ConnectionsValidatorService(),
      connector,
      new AggregationService(),
      new ScoreCacheService(),
      new StubAiCoreClient(),
      audit,
      consent,
      crew as CrewPipelineClient,
    );
    return { svc, audit, consent, connector };
  }

  const connections = [
    { domain: 'banking' as const, institutionId: 'hbl' },
    { domain: 'wallet' as const, institutionId: 'jazzcash' },
    { domain: 'bureau' as const, institutionId: 'datacheck' },
    { domain: 'telco' as const, institutionId: 'jazz' },
  ];

  it('delegates the whole pipeline to pipeline-crew and never runs the in-process path', async () => {
    process.env.PIPELINE_MODE = 'crew';
    const run = jest.fn().mockResolvedValue(result());
    const { svc, consent, connector, audit } = build({ run });

    const res = await svc.execute('bnpl', '42101-1234567-1', connections, CORRELATION, undefined, [
      { consentId: 'cns-1', institutionId: 'hbl' },
    ]);

    expect(run).toHaveBeenCalledWith(
      expect.objectContaining({ applicationId: CORRELATION, useCase: 'bnpl', customerId: '42101-1234567-1' }),
    );
    expect(consent.assertBankingReceipts).not.toHaveBeenCalled(); // Consent Agent owns this now
    expect(connector.fetch).not.toHaveBeenCalled(); // Aggregation Agent owns this now
    expect(audit.log).toHaveBeenCalled();
    expect(res.pipeline?.status).toBe('completed');
  });

  it('still rejects malformed connection sets at the gateway', async () => {
    process.env.PIPELINE_MODE = 'crew';
    const run = jest.fn();
    const { svc } = build({ run });
    await expect(svc.execute('bnpl', 'x', [{ domain: 'banking', institutionId: 'hbl' }], CORRELATION)).rejects.toThrow(
      BadRequestException,
    );
    expect(run).not.toHaveBeenCalled();
  });
});

describe('InternalTokenGuard', () => {
  const env = process.env.PIPELINE_INTERNAL_TOKEN;
  afterEach(() => {
    process.env.PIPELINE_INTERNAL_TOKEN = env;
  });
  const ctx = (headers: Record<string, string>) =>
    ({ switchToHttp: () => ({ getRequest: () => ({ headers }) }) }) as unknown as ExecutionContext;

  it('accepts the configured token and rejects anything else', () => {
    process.env.PIPELINE_INTERNAL_TOKEN = 'secret-token';
    const guard = new InternalTokenGuard();
    expect(guard.canActivate(ctx({ 'x-internal-token': 'secret-token' }))).toBe(true);
    expect(() => guard.canActivate(ctx({ 'x-internal-token': 'wrong' }))).toThrow(UnauthorizedException);
    expect(() => guard.canActivate(ctx({}))).toThrow(UnauthorizedException);
  });

  it('fails closed when no token is configured', () => {
    delete process.env.PIPELINE_INTERNAL_TOKEN;
    expect(() => new InternalTokenGuard().canActivate(ctx({ 'x-internal-token': 'x' }))).toThrow(ServiceUnavailableException);
  });
});
