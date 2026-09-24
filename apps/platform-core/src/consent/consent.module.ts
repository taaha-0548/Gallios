import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module';
import { StaffAuthModule } from '../staff-auth/staff-auth.module';
import { ConsentEntity } from './consent.entity';
import { GrantEventEntity } from './grant-event.entity';
import { AccessReceiptEntity } from './access-receipt.entity';
import { ConsentController } from './consent.controller';
import { ConsentService } from './consent.service';
import { BankCallbackGuard } from './bank-callback.guard';
import { InstitutionRegistryReader } from './institution-registry.reader';
import { BankConsentClient } from './bank-consent.client';
import { ConsentReceiptJwtService } from './consent-receipt-jwt.service';

@Module({
  imports: [
    AuthModule,
    StaffAuthModule,
    TypeOrmModule.forFeature([
      ConsentEntity,
      GrantEventEntity,
      AccessReceiptEntity,
    ]),
  ],
  controllers: [ConsentController],
  providers: [
    ConsentService,
    BankCallbackGuard,
    InstitutionRegistryReader,
    BankConsentClient,
    ConsentReceiptJwtService,
  ],
  exports: [ConsentService],
})
export class ConsentModule {}
