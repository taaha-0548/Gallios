import { Module } from '@nestjs/common';
import { FBR_ENTITIES, ProviderAppModule } from '@gallio/provider-common';
import { ExportModule } from './export/export.module.js';

@Module({
  imports: [
    ProviderAppModule.register({
      entities: FBR_ENTITIES,
      exportModule: ExportModule,
    }),
  ],
})
export class AppModule {}
