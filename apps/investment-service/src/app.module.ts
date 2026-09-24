import { Module } from '@nestjs/common';
import { INVESTMENT_ENTITIES, ProviderAppModule } from '@gallio/provider-common';
import { ExportModule } from './export/export.module.js';

@Module({
  imports: [
    ProviderAppModule.register({
      entities: INVESTMENT_ENTITIES,
      exportModule: ExportModule,
    }),
  ],
})
export class AppModule {}
