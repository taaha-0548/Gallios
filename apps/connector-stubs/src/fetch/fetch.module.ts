import { Module } from '@nestjs/common';
import { FetchController } from './fetch.controller';
import { HolderHttpClient } from './holder-http.client';

@Module({
  controllers: [FetchController],
  providers: [HolderHttpClient],
})
export class FetchModule {}
