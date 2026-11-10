import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { IpRateLimitGuard } from './auth/rate-limit.guards';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from './auth/auth.module';
import { ConnectorsModule } from './connectors/connectors.module';
import { AggregationModule } from './aggregation/aggregation.module';
import { ScoreCacheModule } from './score-cache/score-cache.module';
import { AiCoreModule } from './ai-core/ai-core.module';
import { ScoringModule } from './scoring/scoring.module';
import { HealthModule } from './health/health.module';
import { CorrelationMiddleware } from './common/middleware/correlation.middleware';
import { DeadlineInterceptor } from './common/interceptors/deadline.interceptor';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { HttpLoggingInterceptor } from '@gallio/http-logging';
import { ScoringAuditLogEntity } from './audit-log/scoring-audit-log.entity';
import { AuditLogModule } from './audit-log/audit-log.module';
import { ConsentModule } from './consent/consent.module';
import { ConsentEntity } from './consent/consent.entity';
import { GrantEventEntity } from './consent/grant-event.entity';
import { AccessReceiptEntity } from './consent/access-receipt.entity';
import { StaffUserEntity } from './staff-auth/staff-user.entity';
import { StaffAuthModule } from './staff-auth/staff-auth.module';
import { ApplicationsModule } from './applications/applications.module';
import { ApplicationEntity } from './applications/application.entity';
import { FintechEntity } from './fintech-accounts/fintech.entity';
import { DeveloperEntity } from './fintech-accounts/developer.entity';
import { FintechAccountsModule } from './fintech-accounts/fintech-accounts.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        type: 'postgres',
        host: config.get<string>('DB_HOST', 'localhost'),
        port: Number(config.get<string>('DB_PORT', '5432')),
        username: config.get<string>('DB_USER', 'postgres'),
        password: config.get<string>('DB_PASSWORD', 'postgres'),
        database: config.get<string>('DB_NAME', 'platform_core_db'),
        entities: [
          ScoringAuditLogEntity,
          ConsentEntity,
          GrantEventEntity,
          AccessReceiptEntity,
          StaffUserEntity,
          ApplicationEntity,
          FintechEntity,
          DeveloperEntity,
        ],
        synchronize: true,
        logging: false,
      }),
    }),
    ThrottlerModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => [
        {
          ttl: Number(config.get('THROTTLE_TTL', '60000')),
          limit: Number(config.get('THROTTLE_LIMIT', '100')),
        },
      ],
    }),
    AuthModule,
    FintechAccountsModule,
    HealthModule,
    ConnectorsModule,
    AggregationModule,
    ScoreCacheModule,
    AiCoreModule,
    ScoringModule,
    AuditLogModule,
    ConsentModule,
    StaffAuthModule,
    ApplicationsModule,
  ],
  providers: [
    {
      provide: APP_FILTER,
      useClass: AllExceptionsFilter,
    },
    {
      provide: APP_GUARD,
      useClass: IpRateLimitGuard,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: DeadlineInterceptor,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: HttpLoggingInterceptor,
    },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(CorrelationMiddleware).forRoutes('*');
  }
}
