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
import { FintechAccountsModule } from '../fintech-accounts/fintech-accounts.module';
import { AuditLogModule } from '../audit-log/audit-log.module';
import { ConsentModule } from '../consent/consent.module';

@Module({
  imports: [
    AuthModule,
    FintechAccountsModule, // JwtAuthGuard asks it whether the fintech is active and its credentials are current
    ConnectionsModule,
    ConnectorsModule,
    AggregationModule,
    ScoreCacheModule,
    AiCoreModule,
    AuditLogModule,
    ConsentModule,
  ],
  controllers: [ScoringController, DebugScoringController],
  providers: [ScoringOrchestratorService],
})
export class ScoringModule {}
