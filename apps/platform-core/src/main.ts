// OpenTelemetry must load before NestJS/express/http are required.
import './instrumentation';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import type { OpenAPIObject } from '@nestjs/swagger';
import { ValidationPipe } from '@nestjs/common';
import { loadExportOpenApiDocument } from './swagger/load-export-openapi';
import { JsonLogger, useJsonLogs } from '@gallio/otel';

async function bootstrap() {
  process.env.HTTP_LOG_SERVICE_NAME ??= 'platform-core';
  // Cap request body size (scoring payloads can be large, but reject
  // oversized bodies early instead of buffering them).
  const app = await NestFactory.create(AppModule, {
    bodyParser: false,
    // LOG_FORMAT=json → one JSON object per line with trace_id/span_id (Loki-ready).
    ...(useJsonLogs() ? { logger: new JsonLogger('platform-core') } : {}),
  });
  const { json } = await import('express');
  app.use(json({ limit: process.env.BODY_LIMIT ?? '256kb' }));

  // Dev/PoC only: allows browser-based tools (e.g. apps/gallio-web) running on a
  // different origin/port to call this API directly. Tighten to an explicit allow-list
  // (CORS_ALLOWED_ORIGINS) before any production deployment.
  app.enableCors({
    origin: process.env.CORS_ALLOWED_ORIGINS?.split(',') ?? true,
    credentials: true,
  });

  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: false,
    }),
  );

  const config = new DocumentBuilder()
    .setTitle('Gallios — Open Finance & Risk Scoring Platform API')
    .setDescription(
      `**Gallios** is an Open Finance data aggregation and AI credit/risk scoring platform
compliant with SRS v1.8.

## Architecture Overview

\`\`\`
Partner App ──POST /v1/scoring/{useCase}──► Platform Core (:3000)
                                                │
                              ┌─────────────────┤
                              ▼                 ▼
                    Connector Stub (:8080)   Redis Cache (:6379)
                              │
                    POST /api/export (28 Gallios providers :3000)
                              │
                              ▼
                         AI Core (:8000) [stub in PoC]
\`\`\`

## Payload Pipeline

| Step | Payload | Where documented |
|---|---|---|
| A | Public scoring request | \`Scoring\` tag — \`POST /v1/scoring/{useCase}\` |
| B | Connector fetch in/out | connector-stubs \`POST /v1/fetch\` (:8080/docs) |
| C | Provider export (internal) | **[Export catalog](/docs/export)** (all domains) + per-provider \`:3001–3028/docs\` |
| D | \`aggregatedData\` | \`Debug\` tag — \`POST /internal/debug/aggregate\` (same shape as AI Core input) |
| I | Scoring response | \`Scoring\` tag response body (201) |

Letter **D** here matches this Swagger page. [PAYLOAD_FLOW.md](../../docs/PAYLOAD_FLOW.md) uses extra steps for export JSON vs \`NormalizedFragment\`; payloads are the same.

Non-provider Chapter 12 fields (\`vehicleDetails\`, \`propertyDetails\`, \`applicantFinancials\`) appear only on Platform Core scoring requests.

## Use-case domains

| Use case | Required \`domain\` values in \`dataHolderConnections\` |
|---|---|
| \`bnpl\` | banking, wallet, bureau, telco |
| \`car_loan\` | banking, bureau, fbr |
| \`home_loan\` | banking, bureau, fbr, utility, investment |
| \`sme_lending\` | banking, bureau, fbr, ecommerce, utility |

## Provider Swagger (Gallios export)

| Example | Host URL |
|---|---|
| HBL (BANK001) | http://localhost:3001/docs |
| Bureau (CB001) | http://localhost:3006/docs |
| JazzCash (WAL001) | http://localhost:3007/docs |

All **28** providers: ports **3001–3028** (\`/docs\` on each). **All domain \`include\` enums + examples:** http://localhost:3000/docs/export

Registry: \`infra/docker/institution-registry.json\`.

## Rate Limiting
- **100 requests / 60 seconds** per client IP (configurable via \`THROTTLE_TTL\` / \`THROTTLE_LIMIT\` env vars).
- Exceeded requests receive \`429 Too Many Requests\` with a \`Retry-After\` header.

## Error Response Shape
All errors follow a standardized envelope:
\`\`\`json
{
  "error": {
    "code": "MISSING_REQUIRED_DOMAIN",
    "message": "...",
    "statusCode": 400,
    "correlationId": "<uuid>",
    "timestamp": "2026-08-03T08:00:00.000Z",
    "path": "/v1/scoring/bnpl"
  }
}
\`\`\`
`,
    )
    .setVersion('1.8')
    .addBearerAuth(
      {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        name: 'Authorization',
        description: 'Enter JWT token obtained from POST /v1/auth/token',
        in: 'header',
      },
      'JWT-auth',
    )
    .addApiKey(
      {
        type: 'apiKey',
        name: 'x-bank-callback-secret',
        in: 'header',
        description: 'Shared secret for bank → platform consent callback (CONSENT_CALLBACK_SECRET)',
      },
      'bank-callback',
    )
    .addTag('Auth', 'Partner authentication — obtain a short-lived JWT to call scoring endpoints')
    .addTag(
      'Consent',
      'Banking AIS consent: create pending grant, poll status, bank callback, revoke. ' +
        'Allow UI is on the bank host, not this API. Pending ~48h vs access receipt 15–60 min.',
    )
    .addTag('Scoring', 'Risk scoring endpoints for BNPL, Car Loan, Home Loan, and SME Lending')
    .addTag(
      'Audit',
      'Tamper-evident audit ledger: per-event verify (hash chain + Merkle proof + on-chain anchor), trail, ledger explorer.',
    )
    .addTag(
      'Pipeline',
      'Agent pipeline (PIPELINE_MODE=crew): application status, hash-chained audit trail, agent registry. ' +
        'Live progress: pipeline-crew WS /ws/applications/{correlationId}.',
    )
    .addTag('Health', 'Platform Core liveness check')
    .addTag(
      'Debug',
      'Internal payload inspection endpoints — exposes Payload D (aggregatedData sent to AI Core). ' +
        'Requires ENABLE_DEBUG_ROUTES=true.',
    )
    .addServer('http://localhost:3000', 'Local Development (Docker)')
    .build();

  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('docs', app, document, {
    customSiteTitle: 'Gallios Open Finance API Docs',
    swaggerOptions: {
      persistAuthorization: true,
      tagsSorter: 'alpha',
      operationsSorter: 'alpha',
    },
  });

  const exportOpenApi = loadExportOpenApiDocument();
  if (exportOpenApi) {
    SwaggerModule.setup('docs/export', app, exportOpenApi as OpenAPIObject, {
      customSiteTitle: 'Gallios Export API — all domains (openapi.yaml)',
      swaggerOptions: {
        tagsSorter: 'alpha',
        operationsSorter: 'alpha',
      },
    });
  } else {
    console.warn('[platform-core] docs/openapi.yaml not found — /docs/export skipped');
  }

  await app.listen(process.env.PORT ?? 3000, '0.0.0.0');
}

bootstrap();
