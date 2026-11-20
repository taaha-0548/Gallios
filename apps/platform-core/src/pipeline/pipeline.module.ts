import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ConsentModule } from '../consent/consent.module';
import { CrewPipelineClient } from './crew-pipeline.client';
import { InternalTokenGuard } from './internal-token.guard';
import { PipelineController } from './pipeline.controller';
import { PipelineInternalController } from './pipeline-internal.controller';
import { AuditController, ModelsController } from './audit.controller';

@Module({
  imports: [AuthModule, ConsentModule],
  controllers: [PipelineInternalController, PipelineController, AuditController, ModelsController],
  providers: [CrewPipelineClient, InternalTokenGuard],
  exports: [CrewPipelineClient],
})
export class PipelineModule {}
