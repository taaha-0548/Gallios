import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import type { ProviderConfig } from '../config/load-config.js';
import { patchExportOpenApiForDomain } from './patch-export-openapi.js';

import { DOMAIN_INCLUDE_ENUM } from './domain-export-schema.js';

export function setupProviderSwagger(
  app: INestApplication,
  config: ProviderConfig,
): void {
  const includeList =
    DOMAIN_INCLUDE_ENUM[config.providerDomain]?.join(', ') ?? 'see docs/openapi.yaml';

  const description = `
**Gallios data provider** — \`${config.providerId}\` (${config.providerName}).

| Item | Value |
|------|--------|
| Domain | \`${config.providerDomain}\` |
| Export | \`POST /api/export\` |
| Auth | Header \`x-api-key\` (PoC key in Docker compose / openapi table). Banking also requires \`x-consent-receipt\`. |
| Allowed \`include[]\` | ${includeList} |

**Export route (Swagger):** domain-specific \`include\` **enum**, **full vs minimal** request/response examples.
Connector-stubs calls this internally; partners use Platform Core \`:3000/docs\`.
All domains: \`docs/openapi.yaml\`.
`;

  const docConfig = new DocumentBuilder()
    .setTitle(`Gallios Provider — ${config.providerId} (${config.providerName})`)
    .setDescription(description)
    .setVersion('1.0')
    .addApiKey(
      {
        type: 'apiKey',
        name: 'x-api-key',
        in: 'header',
        description: 'Provider API key (API_KEY env)',
      },
      'x-api-key',
    )
    .addTag('Export', 'POST /api/export')
    .addTag('ConsentStub', 'THIS IS A STUB — bank Allow page + OTP 000000 (banking providers only)')
    .addTag('Health', 'Liveness')
    .addServer(`http://localhost:${config.port}`, 'Container port (map host 3001–3028 in compose)')
    .build();

  const document = SwaggerModule.createDocument(app, docConfig);
  patchExportOpenApiForDomain(document, config);
  SwaggerModule.setup('docs', app, document, {
    customSiteTitle: `${config.providerId} API Docs`,
  });
}
