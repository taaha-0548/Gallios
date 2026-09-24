import { ScoringOrchestratorService } from './scoring-orchestrator.service';
import { ConnectionsValidatorService } from '../connections/connections-validator.service';
import { ConnectorStubHttpClient } from '../connectors/connector-stub.client';
import { AggregationService } from '../aggregation/aggregation.service';
import { ScoreCacheService } from '../score-cache/score-cache.service';
import { StubAiCoreClient } from '../ai-core/stub-ai-core.client';
import { AuditLogService } from '../audit-log/audit-log.service';
import { ConsentService } from '../consent/consent.service';

describe('ScoringOrchestratorService', () => {
  let orchestrator: ScoringOrchestratorService;
  let validator: ConnectionsValidatorService;
  let connector: ConnectorStubHttpClient;
  let aggregation: AggregationService;
  let cache: ScoreCacheService;
  let ai: StubAiCoreClient;
  let auditLog: AuditLogService;

  let consent: ConsentService;

  beforeEach(() => {
    validator = new ConnectionsValidatorService();
    connector = new ConnectorStubHttpClient();
    aggregation = new AggregationService();
    cache = new ScoreCacheService();
    ai = new StubAiCoreClient();
    auditLog = {
      log: jest.fn().mockResolvedValue(null),
      findByCustomerId: jest.fn().mockResolvedValue([]),
      findByCorrelationId: jest.fn().mockResolvedValue(null),
    } as unknown as AuditLogService;

    consent = {
      assertBankingReceipts: jest.fn().mockResolvedValue(new Map([['hbl', 'receipt-jwt']])),
      markReceiptUsed: jest.fn().mockResolvedValue(undefined),
    } as unknown as ConsentService;

    orchestrator = new ScoringOrchestratorService(
      validator,
      connector,
      aggregation,
      cache,
      ai,
      auditLog,
      consent,
    );
  });

  it('should execute scoring flow and return score response', async () => {
    jest.spyOn(connector, 'fetch').mockResolvedValue({
      schemaVersion: 1,
      domain: 'banking',
      institutionId: 'hbl',
      fetchedAt: '2026-08-03T12:00:00Z',
      holderStatus: { accountMatch: true, sharingAllowed: true, denialReason: null },
      features: {},
    });

    const connections = [
      { domain: 'banking' as const, institutionId: 'hbl' },
      { domain: 'wallet' as const, institutionId: 'jazzcash' },
      { domain: 'bureau' as const, institutionId: 'datacheck' },
      { domain: 'telco' as const, institutionId: 'jazz' },
    ];

    const response = await orchestrator.execute(
      'bnpl',
      '42101-1234567-1',
      connections,
      'test-correlation-id',
      undefined,
      [{ consentId: 'cns-1', institutionId: 'hbl' }],
    );

    expect(response.correlationId).toBe('test-correlation-id');
    expect(response.riskAssessment).toBeDefined();
    expect(response.explanation).toBeDefined();
    expect(response.reason).toBeDefined();
    expect(connector.fetch).toHaveBeenCalledWith(
      expect.objectContaining({
        domain: 'banking',
        consentReceipt: 'receipt-jwt',
      }),
      expect.anything(),
    );
  });

  it('throws CONSENT_REQUIRED when the consent gate rejects', async () => {
    const { BadRequestException } = await import('@nestjs/common');
    (consent.assertBankingReceipts as jest.Mock).mockRejectedValue(
      new BadRequestException({ code: 'CONSENT_REQUIRED', message: 'missing' }),
    );
    await expect(
      orchestrator.execute(
        'bnpl',
        '42101-1234567-1',
        [
          { domain: 'banking', institutionId: 'hbl' },
          { domain: 'wallet', institutionId: 'jazzcash' },
          { domain: 'bureau', institutionId: 'datacheck' },
          { domain: 'telco', institutionId: 'jazz' },
        ],
        'corr',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
