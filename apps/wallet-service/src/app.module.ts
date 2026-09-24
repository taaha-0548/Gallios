import { Module } from '@nestjs/common';
import { WALLET_ENTITIES, ProviderAppModule } from '@gallio/provider-common';
import { ExportModule } from './export/export.module.js';

@Module({
  imports: [
    ProviderAppModule.register({
      entities: WALLET_ENTITIES,
      exportModule: ExportModule,
    }),
  ],
})
export class AppModule {}
