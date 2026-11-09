import {
  Body,
  Controller,
  Headers,
  NotFoundException,
  Post,
} from '@nestjs/common';
import type {
  DataHolderConnection,
  ScoringRequestBody,
  UseCaseKey,
} from '@gallio/connector-contracts';
import { CurrentFintech } from '../auth/current-fintech.decorator';
import { Protected } from '../auth/protected.decorator';
import { FintechAccountsService, type FintechIdentity } from '../fintech-accounts/fintech-accounts.service';
import { ConnectionsValidatorService } from '../connections/connections-validator.service';
import { ConnectorStubHttpClient } from '../connectors/connector-stub.client';
import { AggregationService } from '../aggregation/aggregation.service';
import { randomUUID } from 'crypto';
import {
  ApiBearerAuth,
  ApiBody,
  ApiHeader,
  ApiOperation,
  ApiProperty,
  ApiPropertyOptional,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import {
  ApplicantFinancialsDto,
  DataHolderConnectionDto,
  LoanContextDto,
  PropertyDetailsDto,
  ScoringConsentDto,
  VehicleDetailsDto,
} from './dto/scoring-request.dto';
import { ConsentService } from '../consent/consent.service';

// ── Swagger schema classes ──────────────────────────────────────────────────
// This controller is the only place `AggregatedData` — the exact envelope
// forwarded to AI Core (Payload D, docs/PARTNER_PAYLOAD_SPEC.md §2.D) — is
// ever surfaced over HTTP, so it carries the full schema for that payload.

class HolderStatusSchema {
  @ApiProperty({ example: true })
  accountMatch!: boolean;

  @ApiProperty({ example: true })
  sharingAllowed!: boolean;

  @ApiProperty({ example: null, nullable: true })
  denialReason!: string | null;
}

class DomainInstitutionEntrySchema {
  @ApiProperty({ example: 'hbl' })
  institutionId!: string;

  @ApiProperty({ type: () => HolderStatusSchema })
  holderStatus!: HolderStatusSchema;

  @ApiProperty({
    type: 'object',
    additionalProperties: true,
    description: 'Domain-specific features returned by this institution (empty when consent denied)',
    example: { avg_monthly_credit: 85000, avg_monthly_debit: 62000, active_months: 18 },
  })
  features!: Record<string, unknown>;
}

class DomainAggregateSchema {
  @ApiProperty({ type: () => [DomainInstitutionEntrySchema] })
  institutions!: DomainInstitutionEntrySchema[];

  @ApiProperty({
    type: 'object',
    additionalProperties: true,
    required: false,
    description: 'Cross-institution rollup for this domain (only present with 2+ institutions)',
    example: { totalAvgBalance: 145000 },
  })
  rollup?: Record<string, unknown>;
}

class SubjectContextSchema {
  @ApiProperty({ example: '42101-1234567-1' })
  customerId!: string;

  @ApiProperty({ example: 'individual', enum: ['individual', 'business'] })
  subjectType!: string;
}

/**
 * `AggregatedData` (docs/PARTNER_PAYLOAD_SPEC.md §2.D) — the merge of every
 * domain fragment plus metadata. `HttpAiCoreClient` wraps this verbatim as
 * `{ correlationId, use_case, aggregatedData }` in the `POST /internal/score`
 * call to AI Core (see `apps/platform-core/src/ai-core/http-ai-core.client.ts`).
 */
class AggregatedDataSchema {
  @ApiProperty({ example: 1 })
  schemaVersion!: number;

  @ApiProperty({ example: 'a1b2c3d4-e5f6-7890-abcd-ef1234567890' })
  correlationId!: string;

  @ApiProperty({ example: 'bnpl', enum: ['bnpl', 'car_loan', 'home_loan', 'sme_lending'] })
  useCase!: UseCaseKey;

  @ApiProperty({ example: '2026-08-03T08:00:05.000Z' })
  fetchedAt!: string;

  @ApiProperty({ type: () => SubjectContextSchema })
  subjectContext!: SubjectContextSchema;

  @ApiPropertyOptional({
    type: () => DomainAggregateSchema,
    description:
      'Placeholder key — the real object has one key per domain actually attempted this request ' +
      '(e.g. `banking`, `wallet`, `bureau`, `telco`, `fbr`, `utility`, `investment`, `ecommerce`), ' +
      'each only present when that domain was attempted. Not a literal field named `<domain>`.',
    example: {
      banking: {
        institutions: [
          {
            institutionId: 'hbl',
            holderStatus: { accountMatch: true, sharingAllowed: true, denialReason: null },
            features: { avg_monthly_credit: 85000, avg_monthly_debit: 62000, active_months: 18 },
          },
        ],
      },
    },
  })
  ['<domain>']?: DomainAggregateSchema;

  @ApiProperty({
    type: [String],
    example: [],
    description: 'Domains where every targeted institution call timed out, errored, or denied sharing',
  })
  degraded_domains!: string[];

  @ApiProperty({
    type: () => ApplicantFinancialsDto,
    required: false,
    description: 'Passed through verbatim from the request when supplied (SME Lending, providers.md Ch.12A)',
  })
  applicantFinancials?: ApplicantFinancialsDto;

  @ApiProperty({
    type: () => VehicleDetailsDto,
    required: false,
    description: 'Passed through verbatim from the request when supplied (Car Loan, providers.md Ch.12B)',
  })
  vehicleDetails?: VehicleDetailsDto;

  @ApiProperty({
    type: () => PropertyDetailsDto,
    required: false,
    description: 'Passed through verbatim from the request when supplied (Home Loan, providers.md Ch.12C)',
  })
  propertyDetails?: PropertyDetailsDto;

  @ApiProperty({
    type: () => LoanContextDto,
    required: false,
    description:
      'Passed through verbatim from the request when supplied — applicant-declared ' +
      'loan parameters used by AI Core for DBR and affordability scoring.',
  })
  loanContext?: LoanContextDto;
}

class DebugAggregateRequestSchema {
  @ApiProperty({ example: 'bnpl', enum: ['bnpl', 'car_loan', 'home_loan', 'sme_lending'] })
  useCase!: UseCaseKey;

  @ApiProperty({ example: '42101-1234567-1' })
  customerId!: string;

  @ApiProperty({ type: () => [DataHolderConnectionDto] })
  dataHolderConnections!: DataHolderConnectionDto[];

  @ApiProperty({ type: () => [ScoringConsentDto], required: false })
  consents?: ScoringConsentDto[];

  @ApiProperty({ type: () => ApplicantFinancialsDto, required: false })
  applicantFinancials?: ApplicantFinancialsDto;

  @ApiProperty({ type: () => VehicleDetailsDto, required: false })
  vehicleDetails?: VehicleDetailsDto;

  @ApiProperty({ type: () => PropertyDetailsDto, required: false })
  propertyDetails?: PropertyDetailsDto;

  @ApiProperty({ type: () => LoanContextDto, required: false })
  loanContext?: LoanContextDto;
}

class DebugAggregateResponseSchema {
  @ApiProperty({ type: () => AggregatedDataSchema })
  aggregatedData!: AggregatedDataSchema;
}

@ApiTags('Debug')
@ApiBearerAuth('JWT-auth')
@Controller('internal/debug')
export class DebugScoringController {
  constructor(
    private readonly validator: ConnectionsValidatorService,
    private readonly connector: ConnectorStubHttpClient,
    private readonly aggregation: AggregationService,
    private readonly consent: ConsentService,
    private readonly fintechAccounts: FintechAccountsService,
  ) {}

  @Post('aggregate')
  @Protected()
  @ApiOperation({
    summary: 'Inspect Raw AggregatedData Payload (ENABLE_DEBUG_ROUTES=true required)',
    description: `
Runs connection validation + fan-out fetch + aggregation exactly like a real
scoring request, but returns the raw \`aggregatedData\` envelope instead of
calling AI Core — i.e. **Payload D** in the Swagger pipeline table (see \`docs/SWAGGER_UI_REFERENCE.md\`,
\`docs/AGGREGATED_DATA_TO_AI_CORE.md\`):

\`\`\`
A. Public scoring request      → POST /v1/scoring/{useCase} (Scoring tag)
B. Connector fetch             → connector-stubs POST /v1/fetch → NormalizedFragment
C. Provider export (internal)  → POST /api/export (provider :3001–3028/docs)
D. aggregatedData (this route) → input to AI Core / stub (see AGGREGATED_DATA_TO_AI_CORE.md)
E. Public score response       → Scoring tag response (201)
\`\`\`

Disabled unless \`ENABLE_DEBUG_ROUTES=true\`.
`,
  })
  @ApiBody({ type: DebugAggregateRequestSchema })
  @ApiHeader({
    name: 'x-correlation-id',
    required: false,
    description: 'Optional client-supplied UUID for distributed tracing (auto-generated if absent)',
  })
  @ApiResponse({
    status: 200,
    description: 'AggregatedData payload object (Payload D — see description)',
    type: DebugAggregateResponseSchema,
  })
  @ApiResponse({ status: 401, description: 'Missing or invalid JWT' })
  @ApiResponse({ status: 404, description: 'Debug routes disabled' })
  async debugAggregate(
    @Body() body: ScoringRequestBody & { useCase: UseCaseKey },
    @CurrentFintech() fintech: FintechIdentity,
    @Headers('x-correlation-id') correlationHeader?: string,
  ) {
    if (process.env.ENABLE_DEBUG_ROUTES !== 'true') {
      throw new NotFoundException('Debug routes disabled');
    }

    const useCase = body.useCase ?? 'bnpl';
    // The product comes from the body, so the guard can't check it: refuse before any institution's data is read.
    await this.fintechAccounts.assertSubscribed(fintech.id, useCase);
    const correlationId = correlationHeader ?? randomUUID();
    const tasks = this.validator.validate(
      useCase,
      body.dataHolderConnections ?? [],
    );
    const receipts = await this.consent.assertBankingReceipts(
      body.customerId,
      body.dataHolderConnections ?? [],
      body.consents,
    );

    const timeoutMs = 3000;
    const fetchResults = await Promise.all(
      tasks.map(async ({ domain, institutionId }: DataHolderConnection) => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        const fragment = await this.connector.fetch(
          {
            correlationId,
            customerId: body.customerId,
            domain,
            institutionId,
            useCase,
            consentReceipt: receipts.get(institutionId),
          },
          controller.signal,
        );
        clearTimeout(timer);
        return { domain, institutionId, fragment };
      }),
    );

    const aggregatedData = this.aggregation.aggregate(
      useCase,
      body.customerId,
      correlationId,
      fetchResults,
      {
        loanContext: body.loanContext,
        applicantFinancials: body.applicantFinancials,
        vehicleDetails: body.vehicleDetails,
        propertyDetails: body.propertyDetails,
      },
    );

    return { aggregatedData };
  }
}
