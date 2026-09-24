import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  ScoringAuditLogEntity,
  type DataSourceStatus,
} from './scoring-audit-log.entity';

export interface CreateAuditLogDto {
  correlationId: string;
  customerId: string;
  useCase: string;
  dataSources: DataSourceStatus[];
  cacheResult: 'HIT' | 'MISS' | null;
  riskSegment: string | null;
  creditScore: number | null;
  flags: string[] | null;
  reason: string;
  durationMs: number;
}

@Injectable()
export class AuditLogService {
  private readonly logger = new Logger(AuditLogService.name);

  constructor(
    @InjectRepository(ScoringAuditLogEntity)
    private readonly repository: Repository<ScoringAuditLogEntity>,
  ) {}

  async log(dto: CreateAuditLogDto): Promise<ScoringAuditLogEntity | null> {
    try {
      const entry = this.repository.create({
        correlation_id: dto.correlationId,
        customer_id: dto.customerId,
        use_case: dto.useCase,
        data_sources: dto.dataSources,
        cache_result: dto.cacheResult,
        risk_segment: dto.riskSegment,
        credit_score: dto.creditScore,
        flags: dto.flags,
        reason: dto.reason,
        duration_ms: dto.durationMs,
      });

      const saved = await this.repository.save(entry);
      this.logger.log(
        `[AuditLog] Recorded scoring event for correlationId=${dto.correlationId} (id=${saved.id})`,
      );
      return saved;
    } catch (err) {
      this.logger.error(
        `[AuditLog] Failed to persist audit log for correlationId=${dto.correlationId}`,
        err,
      );
      return null;
    }
  }

  async findByCustomerId(customerId: string): Promise<ScoringAuditLogEntity[]> {
    return this.repository.find({
      where: { customer_id: customerId },
      order: { created_at: 'DESC' },
    });
  }

  async findByCorrelationId(correlationId: string): Promise<ScoringAuditLogEntity | null> {
    return this.repository.findOne({
      where: { correlation_id: correlationId },
    });
  }
}
