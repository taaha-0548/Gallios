import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import type {
  DataHolderConnection,
  PublicScoreResponse,
  ScoringConsentRef,
  UseCaseKey,
} from '@gallio/connector-contracts';
import { getMeter, withApplicationSpan } from '@gallio/otel';
import {
  CrewPipelineClient,
  pipelineMode,
  type PipelineResult,
} from '../pipeline/crew-pipeline.client';
import { ConnectionsValidatorService } from '../connections/connections-validator.service';
import { ConnectorStubHttpClient } from '../connectors/connector-stub.client';
import {
  AggregationService,
  type ApplicationData,
} from '../aggregation/aggregation.service';
import { ScoreCacheService } from '../score-cache/score-cache.service';
import { AI_CORE_CLIENT } from '../ai-core/ai-core.module';
import type { AiCoreClientInterface } from '../ai-core/http-ai-core.client';

import { AuditLogService } from '../audit-log/audit-log.service';
import type { DataSourceStatus } from '../audit-log/scoring-audit-log.entity';
import { ConsentService } from '../consent/consent.service';

export interface ExecuteOptions {
  /** The inbound request carried a W3C traceparent → join the caller's trace. */
  joinCallerTrace?: boolean;
}

const meter = getMeter();
const scoringRequests = meter.createCounter('gallio_scoring_requests', {
  description: 'Scoring requests by use case, pipeline mode and outcome',
});
const scoringDuration = meter.createHistogram('gallio_scoring_duration', {
  description: 'Gateway-side scoring latency',
  unit: 'ms',
});

@Injectable()
export class ScoringOrchestratorService {
  private readonly logger = new Logger(ScoringOrchestratorService.name);

  constructor(
    private readonly validator: ConnectionsValidatorService,
    private readonly connector: ConnectorStubHttpClient,
    private readonly aggregation: AggregationService,
    private readonly cache: ScoreCacheService,
    @Inject(AI_CORE_CLIENT) private readonly ai: AiCoreClientInterface,
    private readonly auditLog: AuditLogService,
    private readonly consent: ConsentService,
    @Optional() private readonly crew?: CrewPipelineClient,
  ) {}

  /**
   * PIPELINE_MODE=crew  → pipeline-crew (CrewAI Flow agents, SPEC section 4)
   * PIPELINE_MODE=legacy (default) → the in-process orchestration below.
   * Both return the same PublicScoreResponse contract.
   */
  async execute(
    useCase: UseCaseKey,
    customerId: string,
    connections: DataHolderConnection[],
    correlationId: string,
    applicationData?: ApplicationData,
    consents?: ScoringConsentRef[],
    options: ExecuteOptions = {},
  ): Promise<PublicScoreResponse> {
    const mode = this.crew && pipelineMode() === 'crew' ? 'crew' : 'legacy';
    const started = Date.now();
    let outcome = 'error';
    try {
      const response = await withApplicationSpan(
        'scoring.application',
        {
          applicationId: correlationId,
          joinCallerTrace: Boolean(options.joinCallerTrace),
          attributes: { 'gallio.use_case': useCase, 'gallio.pipeline_mode': mode },
        },
        () =>
          mode === 'crew'
            ? this.executeViaCrew(useCase, customerId, connections, correlationId, applicationData, consents)
            : this.executeLegacy(useCase, customerId, connections, correlationId, applicationData, consents),
      );
      outcome = response.pipeline?.status ?? 'completed';
      return response;
    } catch (err) {
      const code = (err as { response?: { code?: string } })?.response?.code;
      outcome = code ? code.toLowerCase() : 'error';
      throw err;
    } finally {
      scoringRequests.add(1, { use_case: useCase, mode, outcome });
      scoringDuration.record(Date.now() - started, { use_case: useCase, mode });
    }
  }

  private async executeViaCrew(
    useCase: UseCaseKey,
    customerId: string,
    connections: DataHolderConnection[],
    correlationId: string,
    applicationData?: ApplicationData,
    consents?: ScoringConsentRef[],
  ): Promise<PublicScoreResponse> {
    // Request-shape rules stay at the gateway: they are 400s, not pipeline outcomes.
    this.validator.validate(useCase, connections);

    const result = await this.crew!.run({
      applicationId: correlationId,
      useCase,
      customerId,
      connections,
      consents,
      applicationData,
    });

    this.auditLog
      .log({
        correlationId,
        customerId,
        useCase,
        dataSources: [],
        cacheResult: null,
        riskSegment: (result.riskAssessment?.riskSegment as string | undefined) ?? (result.status === 'halted' ? 'declined' : null),
        creditScore: (result.riskAssessment?.creditScore as number | undefined) ?? null,
        flags: result.compliance_flags.map((f) => f.code),
        reason: result.reason ?? result.halt_code ?? result.status,
        durationMs: Math.round(result.duration_ms),
      })
      .catch(() => {});

    return toPublicResponse(correlationId, result);
  }

  private async executeLegacy(
    useCase: UseCaseKey,
    customerId: string,
    connections: DataHolderConnection[],
    correlationId: string,
    applicationData?: ApplicationData,
    consents?: ScoringConsentRef[],
  ): Promise<PublicScoreResponse> {
    const startTime = Date.now();
    const tasks = this.validator.validate(useCase, connections);
    const receiptByInstitution = await this.consent.assertBankingReceipts(
      customerId,
      connections,
      consents,
    );
    const bankingFirst = [
      ...tasks.filter((t) => t.domain === 'banking'),
      ...tasks.filter((t) => t.domain !== 'banking'),
    ];
    const timeoutMs = 3000;
    const dataSourcesStatus: DataSourceStatus[] = [];

    const fetchResults = await Promise.all(
      bankingFirst.map(async ({ domain, institutionId }) => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
          const fragment = await this.connector.fetch(
            {
              correlationId,
              customerId,
              domain,
              institutionId,
              useCase,
              consentReceipt: receiptByInstitution.get(institutionId),
            },
            controller.signal,
          );
          clearTimeout(timer);
          dataSourcesStatus.push({ domain, institutionId, status: '200_ok' });
          if (
            domain === 'banking' &&
            fragment?.holderStatus.sharingAllowed &&
            receiptByInstitution.get(institutionId)
          ) {
            await this.consent.markReceiptUsed(
              receiptByInstitution.get(institutionId)!,
            );
          }
          return { domain, institutionId, fragment };
        } catch (err: any) {
          clearTimeout(timer);
          const statusText = err?.status ? `${err.status}_degraded` : 'degraded';
          dataSourcesStatus.push({ domain, institutionId, status: statusText });
          return { domain, institutionId, fragment: null };
        }
      }),
    );

    const aggregatedData = this.aggregation.aggregate(
      useCase,
      customerId,
      correlationId,
      fetchResults,
      applicationData,
    );

    const keyHash = this.cache.hash(useCase, aggregatedData);
    const cached = await this.cache.get(keyHash);

    let result: PublicScoreResponse;
    let cacheResult: 'HIT' | 'MISS' = 'MISS';

    if (cached) {
      this.logger.log(
        `[ScoreCache] HIT for ${useCase} correlationId=${correlationId} (keyHash=${keyHash.slice(0, 8)}...)`,
      );
      cacheResult = 'HIT';
      result = { correlationId, ...cached };
    } else {
      this.logger.log(
        `[ScoreCache] MISS for ${useCase} correlationId=${correlationId} (keyHash=${keyHash.slice(0, 8)}...) → Invoking AI Core`,
      );
      const scored = await this.ai.score(useCase, aggregatedData);
      await this.cache.set(keyHash, scored);
      result = { correlationId, ...scored };
    }

    const durationMs = Date.now() - startTime;
    const riskAssessment = result.riskAssessment || {};

    // Audit log asynchronously (non-blocking)
    this.auditLog.log({
      correlationId,
      customerId,
      useCase,
      dataSources: dataSourcesStatus,
      cacheResult,
      riskSegment: (riskAssessment as any).riskSegment ?? null,
      creditScore: (riskAssessment as any).creditScore ?? null,
      flags: (riskAssessment as any).flags ?? null,
      reason: result.reason ?? 'unknown',
      durationMs,
    }).catch(() => {});

    return result;
  }
}

const CONSENT_CODES = new Set(['CONSENT_REQUIRED', 'CONSENT_REJECTED']);

/** pipeline-crew result → the public scoring contract (unchanged for partners). */
export function toPublicResponse(correlationId: string, result: PipelineResult): PublicScoreResponse {
  const pipeline: NonNullable<PublicScoreResponse['pipeline']> = {
    status: result.status,
    traceId: result.trace_id,
    manualReviewRequired: result.status === 'manual_review',
    manualReviewReasons: result.manual_review_reasons,
    dataQualityScore: result.data_quality_score,
    complianceFlags: result.compliance_flags.map((f) => f.code),
    auditHeadHash: result.audit_head_hash,
  };

  if (result.status === 'completed' || result.status === 'manual_review') {
    return {
      correlationId,
      riskAssessment: result.riskAssessment ?? {},
      explanation: result.explanation ?? '',
      reason: result.reason ?? 'model_assessment',
      pipeline,
    };
  }

  if (result.status === 'halted') {
    // Same 400 the legacy path raises from ConsentService, so clients see no difference.
    if (result.halt_code && CONSENT_CODES.has(result.halt_code)) {
      throw new BadRequestException({
        code: 'CONSENT_REQUIRED',
        message: result.halt_message ?? 'A granted consent with a live access receipt is required',
      });
    }
    // Compliance hard stop: a decision (decline), not an error. AI Core was never called.
    const code = result.halt_code ?? 'COMPLIANCE_HARD_STOP';
    return {
      correlationId,
      riskAssessment: { riskSegment: 'declined', flags: [code.toLowerCase()] },
      explanation: `The application was stopped by compliance screening (${code}) before credit assessment.`,
      reason: code.toLowerCase(),
      pipeline,
    };
  }

  throw new ServiceUnavailableException({
    code: 'PIPELINE_FAILED',
    message: `Scoring pipeline failed${result.halt_code ? ` (${result.halt_code})` : ''}; it is safe to retry with the same x-correlation-id`,
  });
}
