import { Module } from '@nestjs/common';
import { ECOMMERCE_ENTITIES, ProviderAppModule } from '@gallio/provider-common';
import { ExportModule } from './export/export.module.js';

@Module({
  imports: [
    ProviderAppModule.register({
      entities: ECOMMERCE_ENTITIES,
      exportModule: ExportModule,
    }),
  ],
})
export class AppModule {}
