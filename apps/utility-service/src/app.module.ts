import { Module } from '@nestjs/common';
import { UTILITY_ENTITIES, ProviderAppModule } from '@gallio/provider-common';
import { ExportModule } from './export/export.module.js';

@Module({
  imports: [
    ProviderAppModule.register({
      entities: UTILITY_ENTITIES,
      exportModule: ExportModule,
    }),
  ],
})
export class AppModule {}
