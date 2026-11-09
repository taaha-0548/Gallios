import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthController } from '../auth/auth.controller';
import { AuthModule } from '../auth/auth.module';
import { FintechSignupController } from './fintech-signup.controller';
import { DeveloperEntity } from './developer.entity';
import { FintechEntity } from './fintech.entity';
import { FintechAccountsService } from './fintech-accounts.service';

@Module({
  imports: [AuthModule, TypeOrmModule.forFeature([FintechEntity, DeveloperEntity])],
  controllers: [
    AuthController, // POST /v1/auth/token: exchanges a fintech's credentials for an access token
    FintechSignupController, // POST /v1/fintechs: a fintech signs itself up
  ],
  providers: [FintechAccountsService],
  exports: [FintechAccountsService],
})
export class FintechAccountsModule {}
