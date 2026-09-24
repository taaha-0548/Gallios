import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import type { EntitySchema } from 'typeorm';

@Module({})
export class DatabaseModule {
  static forRoot(entities: (Function | EntitySchema)[]) {
    return TypeOrmModule.forRoot({
      type: 'postgres',
      host: process.env.DB_HOST ?? 'localhost',
      port: Number(process.env.DB_PORT ?? 5432),
      username: process.env.DB_USER ?? 'postgres',
      password: process.env.DB_PASSWORD ?? 'postgres',
      database: process.env.DB_NAME,
      entities,
      synchronize: true,
      logging: false,
    });
  }

  static forFeature(entities: (Function | EntitySchema)[]) {
    return TypeOrmModule.forFeature(entities);
  }
}
