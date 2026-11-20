import { Module } from '@nestjs/common';
import { ConnectionsModule } from '../connections/connections.module';
import { ConnectorsModule } from '../connectors/connectors.module';
import { AggregationModule } from '../aggregation/aggregation.module';
import { ScoreCacheModule } from '../score-cache/score-cache.module';
import { AiCoreModule } from '../ai-core/ai-core.module';
import { ScoringController } from './scoring.controller';
import { DebugScoringController } from './debug-scoring.controller';
import { ScoringOrchestratorService } from './scoring-orchestrator.service';

import { AuthModule } from '../auth/auth.module';
import { AuditLogModule } from '../audit-log/audit-log.module';
import { ConsentModule } from '../consent/consent.module';
import { PipelineModule } from '../pipeline/pipeline.module';

@Module({
  imports: [
    AuthModule,
    ConnectionsModule,
    ConnectorsModule,
    AggregationModule,
    ScoreCacheModule,
    AiCoreModule,
    AuditLogModule,
    ConsentModule,
    PipelineModule,
  ],
  controllers: [ScoringController, DebugScoringController],
  providers: [ScoringOrchestratorService],
})
export class ScoringModule {}
