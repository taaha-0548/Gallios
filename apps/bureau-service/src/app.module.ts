import { Module } from '@nestjs/common';
import { BUREAU_ENTITIES, ProviderAppModule } from '@gallio/provider-common';
import { ExportModule } from './export/export.module.js';

@Module({
  imports: [
    ProviderAppModule.register({
      entities: BUREAU_ENTITIES,
      exportModule: ExportModule,
    }),
  ],
})
export class AppModule {}
