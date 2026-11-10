import { Inject, Injectable, Logger } from '@nestjs/common';
import type {
  DataHolderConnection,
  PublicScoreResponse,
  ScoringConsentRef,
  UseCaseKey,
} from '@gallio/connector-contracts';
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
  ) {}

  async execute(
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
        } catch (err: unknown) {
          clearTimeout(timer);
          const status = (err as { status?: number } | null)?.status;
          const statusText = status ? `${status}_degraded` : 'degraded';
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
        `[ScoreCache] HIT for ${useCase}:${customerId} (keyHash=${keyHash.slice(0, 8)}...)`,
      );
      cacheResult = 'HIT';
      result = { correlationId, ...cached };
    } else {
      this.logger.log(
        `[ScoreCache] MISS for ${useCase}:${customerId} (keyHash=${keyHash.slice(0, 8)}...) → Invoking AI Core`,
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
      riskSegment: (riskAssessment.riskSegment as string | undefined) ?? null,
      creditScore: (riskAssessment.creditScore as number | undefined) ?? null,
      flags: (riskAssessment.flags as string[] | undefined) ?? null,
      reason: result.reason ?? 'unknown',
      durationMs,
    }).catch(() => {});

    return result;
  }
}
