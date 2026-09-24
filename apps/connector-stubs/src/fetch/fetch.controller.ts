import {
  Body,
  Controller,
  HttpCode,
  NotFoundException,
  Post,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { ConnectorFetchRequest } from '@gallio/connector-contracts';
import { DATA_DOMAIN_KEYS } from '@gallio/connector-contracts';
import {
  ApiBody,
  ApiOperation,
  ApiProperty,
  ApiResponse,
  ApiTags,
  ApiExtraModels,
  getSchemaPath,
} from '@nestjs/swagger';
import {
  CONNECTOR_FETCH_BODY_EXAMPLES,
  CONNECTOR_FRAGMENT_RESPONSE_EXAMPLES,
} from './connector-swagger-examples';
import {
  HolderHttpClient,
  HolderNotFoundError,
  HolderNotRegisteredError,
  HolderUpstreamError,
} from './holder-http.client';

// ── Swagger schema classes ─────────────────────────────────────────────────

class HolderStatusSchema {
  @ApiProperty({ example: true, description: 'Customer was found in the holder\'s system' })
  accountMatch!: boolean;

  @ApiProperty({ example: true, description: 'Customer has granted open-finance sharing consent' })
  sharingAllowed!: boolean;

  @ApiProperty({ example: null, nullable: true, description: 'Reason sharing was denied, or null' })
  denialReason!: string | null;
}

class NormalizedFragmentSchema {
  @ApiProperty({ example: 1 })
  schemaVersion!: number;

  @ApiProperty({
    example: 'banking',
    enum: ['ecommerce', 'utility', 'telco', 'investment', 'banking', 'wallet', 'bureau', 'fbr'],
    description: 'Data domain this fragment belongs to',
  })
  domain!: string;

  @ApiProperty({ example: 'hbl', description: 'Institution that supplied the data' })
  institutionId!: string;

  @ApiProperty({ example: '2026-08-03T08:30:00.000Z' })
  fetchedAt!: string;

  @ApiProperty({ type: () => HolderStatusSchema })
  holderStatus!: HolderStatusSchema;

  @ApiProperty({
    type: 'object',
    additionalProperties: true,
    description: 'Domain-specific financial features (see response examples per domain; empty when sharingAllowed=false)',
  })
  features!: Record<string, unknown>;
}

class ConnectorFetchRequestSchema {
  @ApiProperty({ example: 'a1b2c3d4-e5f6-7890-abcd-ef1234567890', description: 'Trace ID for this request (UUID)' })
  correlationId!: string;

  @ApiProperty({ example: '42101-1234567-1', description: 'Primary subject id (CNIC); forwarded to provider export as `cnic`' })
  customerId!: string;

  @ApiProperty({
    example: 'banking',
    enum: ['ecommerce', 'utility', 'telco', 'investment', 'banking', 'wallet', 'bureau', 'fbr'],
    description: 'Target data domain',
  })
  domain!: string;

  @ApiProperty({
    example: 'hbl',
    description: 'Institution ID — must be a registered key in institution-registry.json',
  })
  institutionId!: string;

  @ApiProperty({
    example: 'bnpl',
    enum: ['bnpl', 'car_loan', 'home_loan', 'sme_lending'],
    description: 'Use case — selects default `include[]` and feature projection in export-to-features',
  })
  useCase!: string;

  @ApiProperty({
    example: 365,
    required: false,
    description: 'Optional lookback window in days (defaults to holder\'s configured value)',
  })
  lookbackDays?: number;

  @ApiProperty({
    example: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...',
    required: false,
    description:
      'AccessReceipt JWT from platform-core. Required for domain=banking; forwarded as x-consent-receipt. ' +
      'Missing/invalid/expired → fragment holderStatus.denialReason consent_missing | expired.',
  })
  consentReceipt?: string;
}

// ── Institution Registry Reference ────────────────────────────────────────
/**
 * All 28 providers: infra/docker/institution-registry.json
 * Example: banking:hbl → http://bank001-server:3000/api/export (x-api-key)
 */

@ApiTags('Connector')
@ApiExtraModels(NormalizedFragmentSchema, HolderStatusSchema, ConnectorFetchRequestSchema)
@Controller('v1')
export class FetchController {
  constructor(private readonly holderClient: HolderHttpClient) {}

  @Post('fetch')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Fetch Normalized Financial Fragment',
    description: `
Resolves \`domain:institutionId\` against [institution-registry.json](infra/docker/institution-registry.json),
builds a Gallios export request, and POSTs to \`<baseUrl>/api/export\` with \`x-api-key\`.
Maps the provider JSON to a normalized \`NormalizedFragment\`.

**Upstream export (conditional):** connector builds \`POST /api/export\` with identity from \`customerId\`, default \`include[]\` per \`domain\`, and optional \`lookbackDays\` → \`start_date\`/\`end_date\`. Provider Swagger (per port \`:3001–3028\`) documents **allowed \`include\` values** and **full vs minimal** 201 bodies for that institution's domain.

Response **examples** below show projected \`features\` per domain (\`docs/PARTNER_PAYLOAD_SPEC.md\` §4).

Timeout: \`HOLDER_HTTP_TIMEOUT_MS\` (default 2500 ms). Banking fetches require \`consentReceipt\`; missing ticket does not call export.
`,
  })
  @ApiBody({
    type: ConnectorFetchRequestSchema,
    examples: CONNECTOR_FETCH_BODY_EXAMPLES,
  })
  @ApiResponse({
    status: 200,
    description: 'Normalized financial fragment — `features` varies by request `domain`',
    content: {
      'application/json': {
        schema: { $ref: getSchemaPath(NormalizedFragmentSchema) },
        examples: CONNECTOR_FRAGMENT_RESPONSE_EXAMPLES,
      },
    },
  })
  @ApiResponse({
    status: 404,
    description: '`domain` not in the valid list, `institutionId` not in registry, or identity not found at provider export (404)',
  })
  @ApiResponse({
    status: 503,
    description: 'Upstream provider export API returned a non-success status',
  })
  async fetch(@Body() body: ConnectorFetchRequest) {
    if (!DATA_DOMAIN_KEYS.includes(body.domain)) {
      throw new NotFoundException();
    }
    try {
      return await this.holderClient.fetchHolder(body);
    } catch (e) {
      if (e instanceof HolderNotRegisteredError || e instanceof HolderNotFoundError) {
        throw new NotFoundException();
      }
      if (e instanceof HolderUpstreamError) {
        throw new ServiceUnavailableException();
      }
      throw e;
    }
  }
}
