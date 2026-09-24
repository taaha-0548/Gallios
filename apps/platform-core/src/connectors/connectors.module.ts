import { Module } from '@nestjs/common';
import { ConnectorStubHttpClient } from './connector-stub.client';

@Module({
  providers: [ConnectorStubHttpClient],
  exports: [ConnectorStubHttpClient],
})
export class ConnectorsModule {}
