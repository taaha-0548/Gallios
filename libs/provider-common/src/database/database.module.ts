import { Module, type Type } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import type { EntitySchema } from 'typeorm';

@Module({})
export class DatabaseModule {
  static forRoot(entities: (Type<unknown> | EntitySchema)[]) {
    return TypeOrmModule.forRoot({
      type: 'postgres',
      host: process.env.DB_HOST ?? 'localhost',
      port: Number(process.env.DB_PORT ?? 5432),
      username: process.env.DB_USER ?? 'postgres',
      password: process.env.DB_PASSWORD ?? 'postgres',
      database: process.env.DB_NAME,
      entities,
      synchronize: true,
      // On a hosted platform the database can restart or come up after this service; wait for it (~2 min) instead of exiting.
      retryAttempts: 40,
      retryDelay: 3000,
      logging: false,
    });
  }

  static forFeature(entities: (Type<unknown> | EntitySchema)[]) {
    return TypeOrmModule.forFeature(entities);
  }
}
