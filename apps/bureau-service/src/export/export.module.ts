import { Module } from '@nestjs/common';
import { BUREAU_ENTITIES, DatabaseModule, DomainExportService, ExportController } from '@gallio/provider-common';
import { ExportService, BureauSeedRunner } from './export.service.js';

@Module({
  imports: [DatabaseModule.forFeature(BUREAU_ENTITIES)],
  controllers: [ExportController],
  providers: [
    ExportService,
    { provide: DomainExportService, useExisting: ExportService },
    BureauSeedRunner,
  ],
})
export class ExportModule {}
