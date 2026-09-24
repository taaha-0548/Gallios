import { Module } from '@nestjs/common';
import { TELCO_ENTITIES, ProviderAppModule } from '@gallio/provider-common';
import { ExportModule } from './export/export.module.js';

@Module({
  imports: [
    ProviderAppModule.register({
      entities: TELCO_ENTITIES,
      exportModule: ExportModule,
    }),
  ],
})
export class AppModule {}
