import { Module } from '@nestjs/common';
import { BANK_ENTITIES, ConsentStubModule, ProviderAppModule } from '@gallio/provider-common';
import { ExportModule } from './export/export.module.js';

@Module({
  imports: [
    ProviderAppModule.register({
      entities: BANK_ENTITIES,
      exportModule: ExportModule,
    }),
    ConsentStubModule,
  ],
})
export class AppModule {}
