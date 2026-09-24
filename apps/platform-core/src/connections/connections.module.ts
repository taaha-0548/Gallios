import { Module } from '@nestjs/common';
import { ConnectionsValidatorService } from './connections-validator.service';

@Module({
  providers: [ConnectionsValidatorService],
  exports: [ConnectionsValidatorService],
})
export class ConnectionsModule {}
