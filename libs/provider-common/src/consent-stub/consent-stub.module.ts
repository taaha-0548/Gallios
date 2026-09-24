import { Module } from '@nestjs/common';
import { ConsentOtpStore } from './consent-otp.store.js';
import { ConsentStubController } from './consent-stub.controller.js';
import { BankCallbackSecretGuard } from './bank-callback-secret.guard.js';

@Module({
  controllers: [ConsentStubController],
  providers: [ConsentOtpStore, BankCallbackSecretGuard],
  exports: [ConsentOtpStore],
})
export class ConsentStubModule {}
