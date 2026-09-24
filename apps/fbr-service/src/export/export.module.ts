import { Module } from '@nestjs/common';
import { FBR_ENTITIES, DatabaseModule, DomainExportService, ExportController } from '@gallio/provider-common';
import { ExportService, FbrSeedRunner } from './export.service.js';

@Module({
  imports: [DatabaseModule.forFeature(FBR_ENTITIES)],
  controllers: [ExportController],
  providers: [
    ExportService,
    { provide: DomainExportService, useExisting: ExportService },
    FbrSeedRunner,
  ],
})
export class ExportModule {}
