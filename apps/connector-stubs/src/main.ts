// OpenTelemetry must load before NestJS/express/http are required.
import './instrumentation';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { JsonLogger, useJsonLogs } from '@gallio/otel';

async function bootstrap() {
  process.env.HTTP_LOG_SERVICE_NAME ??= 'connector-stubs';
  const app = await NestFactory.create(
    AppModule,
    useJsonLogs() ? { logger: new JsonLogger('connector-stubs') } : {},
  );

  const config = new DocumentBuilder()
    .setTitle('Gallios — Connector Stub Gateway')
    .setDescription(
      'Internal adapter between Platform Core and **Gallios provider** export APIs.\n\n' +
        'Each `POST /v1/fetch` resolves `domain:institutionId` via `institution-registry.json`, ' +
        'builds an export body (`cnic` / `brn` / `ntn` / `mobile_number`, `include[]`, dates), ' +
        'then calls `POST {baseUrl}/api/export` with header `x-api-key`.\n\n' +
        '**Banking:** `consentReceipt` is required; forwarded as `x-consent-receipt`. ' +
        'Missing/invalid/expired → `holderStatus.denialReason` `consent_missing` | `expired`. ' +
        'No customer Allow UI on this host.\n\n' +
        'Provider Swagger (PoC): host ports **3001–3028** → `/docs`. ' +
        'Canonical contract: `docs/openapi.yaml`.\n\n' +
        'Runs on port **8080** inside Docker.',
    )
    .setVersion('1.8')
    .addTag('Connector', 'Fetch proxy → provider export → NormalizedFragment')
    .addTag('Health', 'Connector liveness')
    .addServer('http://localhost:8080', 'Local Docker')
    .build();

  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('docs', app, document, {
    customSiteTitle: 'Gallios Connector Stub API Docs',
  });

  await app.listen(process.env.PORT ?? 8080, '0.0.0.0');
}

bootstrap();
