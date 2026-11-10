import { DynamicModule, Module, Type } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import type { EntitySchema } from 'typeorm';
import { DatabaseModule } from './database/database.module.js';
import { HealthModule } from './health/health.module.js';

export interface ProviderAppOptions {
  entities: (Type<unknown> | EntitySchema)[];
  exportModule: Type<unknown>;
  seedModule?: Type<unknown>;
}

@Module({})
export class ProviderAppModule {
  static register(options: ProviderAppOptions): DynamicModule {
    const imports = [
      ThrottlerModule.forRoot([{ ttl: 60000, limit: Number(process.env.THROTTLE_LIMIT ?? 10) }]),
      DatabaseModule.forRoot(options.entities),
      HealthModule,
      options.exportModule,
    ];
    if (options.seedModule) {
      imports.push(options.seedModule);
    }
    return {
      module: ProviderAppModule,
      imports,
      providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
    };
  }
}
