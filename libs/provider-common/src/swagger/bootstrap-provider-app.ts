import { ValidationPipe, type Type } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { urlencoded } from 'express';
import { loadConfig } from '../config/load-config.js';
import { setupProviderSwagger } from './setup-provider-swagger.js';

export async function bootstrapProviderApp(AppModule: Type<unknown>): Promise<void> {
  const config = loadConfig();
  process.env.HTTP_LOG_SERVICE_NAME ??= config.providerId.toLowerCase();

  const app = await NestFactory.create(AppModule);
  app.use(urlencoded({ extended: true }));
  app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true }));
  setupProviderSwagger(app, config);
  await app.listen(config.port, '0.0.0.0');
}
