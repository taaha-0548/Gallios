import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module';
import { StaffUserEntity } from './staff-user.entity';
import { StaffAuthService } from './staff-auth.service';
import { StaffAuthController } from './staff-auth.controller';
import { StaffJwtAuthGuard } from './staff-jwt-auth.guard';

@Module({
  imports: [AuthModule, TypeOrmModule.forFeature([StaffUserEntity])],
  controllers: [StaffAuthController],
  providers: [StaffAuthService, StaffJwtAuthGuard],
  exports: [StaffAuthService, StaffJwtAuthGuard],
})
export class StaffAuthModule {}
