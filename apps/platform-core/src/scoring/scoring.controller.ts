import {
  Body,
  Controller,
  Headers,
  Post,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import type { UseCaseKey } from '@gallio/connector-contracts';
import { Protected } from '../auth/protected.decorator';
import { ScoringOrchestratorService } from './scoring-orchestrator.service';
import { randomUUID } from 'crypto';
import {
  ApiBearerAuth,
  ApiBody,
  ApiHeader,
  ApiOperation,
  ApiProperty,
  ApiResponse,
  ApiTags,
  ApiExtraModels,
  getSchemaPath,
} from '@nestjs/swagger';
import { ScoringRequestDto, DataHolderConnectionDto } from './dto/scoring-request.dto';

// ── Response schema classes ────────────────────────────────────────────────

class RiskAssessmentSchema {
  @ApiProperty({
    example: 783,
    required: false,
    description: 'Credit score (300–900) — BNPL, Car Loan, Home Loan',
  })
  creditScore?: number;

  @ApiProperty({
    example: 710,
    required: false,
    description: 'SME credit score (300–900) — SME Lending only',
  })
  smeCreditScore?: number;

  @ApiProperty({
    example: 85,
    required: false,
    description: 'Business health score (0–100) — SME Lending only',
  })
  businessHealthScore?: number;

  @ApiProperty({
    example: 101000,
    required: false,
    description: 'Recommended credit limit (PKR) — BNPL only',
  })
  recommendedCreditLimit?: number;

  @ApiProperty({
    example: '60_months',
    required: false,
    description: 'Recommended loan tenure — Car/Home Loan',
  })
  recommendedLoanTenure?: string;

  @ApiProperty({
    example: 0.284,
    required: false,
    description: 'Debt-burden ratio (existing debt + new EMI) / effective income',
  })
  debtBurdenRatio?: number;

  @ApiProperty({
    example: 0.8,
    required: false,
    description: 'Loan-to-value ratio — Car/Home Loan',
  })
  loanToValueRatio?: number;

  @ApiProperty({
    example: ['No salary credit detected'],
    required: false,
    description: 'Soft risk flags raised by the model',
  })
  flags?: string[];

  @ApiProperty({
    example: 'low_risk',
    enum: ['low_risk', 'medium_risk', 'high_risk', 'declined'],
    description: 'Final risk segment',
  })
  riskSegment!: string;

  @ApiProperty({
    type: 'object',
    additionalProperties: true,
    required: false,
    description: 'Explainable decision factors — Home Loan only',
  })
  explainableDecisionFactors?: string[];

  @ApiProperty({
    type: 'object',
    additionalProperties: true,
    required: false,
    description: 'Debug — individual model component contributions',
  })
  _components?: Record<string, unknown>;
}

class PublicScoreResponseSchema {
  @ApiProperty({
    example: 'a1b2c3d4-e5f6-7890-abcd-ef1234567890',
    description: 'The correlationId from the request, for distributed tracing',
  })
  correlationId!: string;

  @ApiProperty({
    type: () => RiskAssessmentSchema,
    description: 'AI model risk assessment output (fields vary by use case — see response examples on each route)',
  })
  riskAssessment!: RiskAssessmentSchema;

  @ApiProperty({
    example: 'The credit decision is based on a low-risk assessment with a credit score of 783.',
    description: 'Human-readable explanation of the scoring outcome',
  })
  explanation!: string;

  @ApiProperty({
    example: 'model_assessment',
    description: 'Reason category — `model_assessment` for live output, or a hard-stop code',
  })
  reason!: string;
}

const CORRELATION_EXAMPLE = 'a1b2c3d4-e5f6-7890-abcd-ef1234567890';

const SCORING_RESPONSE_BY_USE_CASE = {
  bnpl: {
    summary: 'BNPL — live model output (example)',
    value: {
      correlationId: CORRELATION_EXAMPLE,
      riskAssessment: {
        creditScore: 783,
        recommendedCreditLimit: 101000,
        debtBurdenRatio: 0.284,
        riskSegment: 'low_risk',
        flags: ['no_salary_credit_detected'],
        _components: {
          dti: 0.915,
          bureau: 0.825,
          cashflow: 0.945,
          telco: 0.375,
          history: 0,
          salary: 0,
        },
      },
      explanation:
        'The credit decision is based on a low-risk assessment with a credit score of 783, indicating a strong credit profile. However, the absence of salary credit detection may have slightly impacted the evaluation.',
      reason: 'model_assessment',
    },
  },
  car_loan: {
    summary: 'Car loan — live model output (example)',
    value: {
      correlationId: CORRELATION_EXAMPLE,
      riskAssessment: {
        creditScore: 720,
        recommendedLoanTenure: '60_months',
        loanToValueRatio: 0.8,
        debtBurdenRatio: 0.321,
        riskSegment: 'low_risk',
        flags: [],
        _components: {
          dti: 0.75,
          bureau: 0.85,
          ltv: 0.6,
          fbr: 0.9,
          employment: 0.8,
        },
      },
      explanation:
        'The car loan applicant presents a low-risk profile with a strong credit score of 720, adequate income-to-debt headroom, and a compliant tax record.',
      reason: 'model_assessment',
    },
  },
  home_loan: {
    summary: 'Home loan — live model output (example)',
    value: {
      correlationId: CORRELATION_EXAMPLE,
      riskAssessment: {
        creditScore: 750,
        recommendedLoanTenure: '240_months',
        loanToValueRatio: 0.8,
        debtBurdenRatio: 0.32,
        explainableDecisionFactors: [
          'DBR: 32.0% (acceptable)',
          'Bureau utilisation: 25% (good)',
          'Employment tenure: 96 months (stable)',
          'Asset coverage ratio: 0.42 (strong)',
        ],
        riskSegment: 'low_risk',
        flags: [],
        _components: {
          dbr: 0.75,
          bureau: 0.85,
          employment: 0.9,
          assets: 0.7,
          fbr: 0.8,
          utility: 0.9,
        },
      },
      explanation:
        'The mortgage application reflects a low-risk borrower with stable employment, a manageable debt burden ratio of 0.32, and strong asset coverage.',
      reason: 'model_assessment',
    },
  },
  sme_lending: {
    summary: 'SME lending — live model output (example)',
    value: {
      correlationId: CORRELATION_EXAMPLE,
      riskAssessment: {
        smeCreditScore: 710,
        businessHealthScore: 85,
        debtBurdenRatio: 0.287,
        riskSegment: 'low_risk',
        flags: [],
        _components: {
          credit: {
            dbr: 0.75,
            bureau: 0.8,
            fbr: 0.9,
            de_ratio: 0.8,
            banking_age: 0.6,
            utility: 0.9,
          },
          health: {
            margin: 0.8,
            ocf: 0.9,
            revenue: 0.85,
            ar: 0.9,
            ecomm: 0.7,
            wc: 0.8,
          },
        },
      },
      explanation:
        'The SME exhibits a healthy business profile with strong cash flow coverage, consistent revenue, and a solid credit score of 710.',
      reason: 'model_assessment',
    },
  },
} as const;

// ── Scoring request examples by use case ──────────────────────────────────

const BNPL_EXAMPLE = {
  customerId: '42101-1234567-1',
  dataHolderConnections: [
    { domain: 'banking', institutionId: 'hbl' },
    { domain: 'wallet', institutionId: 'jazzcash' },
    { domain: 'bureau', institutionId: 'datacheck' },
    { domain: 'telco', institutionId: 'jazz' },
  ],
  consents: [{ consentId: 'cns-uuid', institutionId: 'hbl' }],
  // Applicant-declared loan parameters from the UI form — used by AI Core
  // for DBR (debt-burden ratio), credit limit, and affordability scoring.
  loanContext: {
    requestedAmountPKR: 1100000,
    declaredMonthlyIncomePKR: 190000,
    requestedTenureMonths: 12,
  },
};

const CAR_LOAN_EXAMPLE = {
  customerId: '42201-9876543-2',
  dataHolderConnections: [
    { domain: 'banking', institutionId: 'hbl' },
    { domain: 'bureau', institutionId: 'datacheck' },
    { domain: 'fbr', institutionId: 'fbr' },
  ],
  consents: [{ consentId: 'cns-uuid', institutionId: 'hbl' }],
  // Non-provider, application-time data (providers.md Ch.12B) — collected by the
  // fintech from the applicant (dealer invoice / sale agreement), not obtainable
  // from any Open Finance provider. Used for the Loan-to-Value ratio.
  vehicleDetails: {
    vehiclePrice: 4500000,
    make: 'Toyota',
    model: 'Corolla Altis',
    yearOfManufacture: 2024,
    downPaymentAmount: 900000,
  },
  // Applicant-declared loan parameters — used for EMI affordability + DBR.
  loanContext: {
    requestedAmountPKR: 3600000,
    declaredMonthlyIncomePKR: 350000,
    requestedTenureMonths: 48,
  },
};

const HOME_LOAN_EXAMPLE = {
  customerId: '42301-1111111-3',
  dataHolderConnections: [
    { domain: 'banking', institutionId: 'hbl' },
    { domain: 'bureau', institutionId: 'datacheck' },
    { domain: 'fbr', institutionId: 'fbr' },
    { domain: 'utility', institutionId: 'lesco' },
    { domain: 'investment', institutionId: 'mcb_asset' },
  ],
  consents: [{ consentId: 'cns-uuid', institutionId: 'hbl' }],
  // Non-provider, application-time data (providers.md Ch.12C) — collected by the
  // fintech from the applicant (sale agreement / valuation report), not obtainable
  // from any Open Finance provider. Used for the Loan-to-Value ratio.
  propertyDetails: {
    propertyValue: 25000000,
    propertyType: 'house',
    location: 'Lahore',
    propertyArea: 500,
    ownershipType: 'freehold',
  },
  // Applicant-declared loan parameters — used for DBR + mortgage EMI estimation.
  loanContext: {
    requestedAmountPKR: 20000000,
    declaredMonthlyIncomePKR: 800000,
    requestedTenureMonths: 240,
  },
};

const SME_EXAMPLE = {
  customerId: '42401-2222222-4',
  dataHolderConnections: [
    { domain: 'banking', institutionId: 'hbl' },
    { domain: 'bureau', institutionId: 'datacheck' },
    { domain: 'fbr', institutionId: 'fbr' },
    { domain: 'ecommerce', institutionId: 'daraz_merchant' },
    { domain: 'utility', institutionId: 'ssgc' },
  ],
  consents: [{ consentId: 'cns-uuid', institutionId: 'hbl' }],
  // Non-provider, application-time data (providers.md Ch.12A) — financial
  // statements collected by the fintech from the applicant business, not
  // obtainable from any Open Finance provider.
  applicantFinancials: {
    totalAssets: 12000000,
    currentAssets: 4500000,
    totalLiabilities: 5200000,
    currentLiabilities: 2100000,
    shareholderEquity: 6800000,
    totalRevenue: 44000000,
    netProfit: 3200000,
    operatingCashFlow: 4100000,
    arAging: { current: 1200000, days30: 180000, days60: 90000, days90Plus: 45000 },
    apAging: { current: 800000, days30: 120000, days60: 60000, days90Plus: 30000 },
  },
  // Applicant-declared loan parameters — used to supplement the business
  // revenue/inflow check in the SME credit score.
  loanContext: {
    requestedAmountPKR: 5000000,
    declaredMonthlyIncomePKR: 1200000,
    requestedTenureMonths: 60,
  },
};

// ── Controller ─────────────────────────────────────────────────────────────

@ApiTags('Scoring')
@ApiBearerAuth('JWT-auth')
@ApiExtraModels(PublicScoreResponseSchema, RiskAssessmentSchema)
@Controller('v1/scoring')
@UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
export class ScoringController {
  constructor(private readonly orchestrator: ScoringOrchestratorService) {}

  @Post('bnpl')
  @Protected('bnpl')
  @ApiOperation({
    summary: 'BNPL Risk Assessment & Credit Limit',
    description: `
Executes the full Open Finance data aggregation and AI credit scoring pipeline
for **Buy Now Pay Later (BNPL)** use case.

**Required domain connections**: \`banking\`, \`wallet\`, \`bureau\`, \`telco\`

**Flow**:
1. Validates connections — all four domains must be present.
2. Fetches a \`NormalizedFragment\` per connection (connector-stubs → \`POST /api/export\` on Gallios providers).
3. Aggregates fragments into \`aggregatedData\`.
4. Checks Redis cache — returns cached result if hash matches (TTL: 24h).
5. Calls AI Core \`/internal/score\` (or **stub** when \`AI_CORE_STUB_MODE=golden\`) — returns \`riskAssessment\`, \`explanation\`, \`reason\`.

**Error codes**:
| Code | Meaning |
|------|---------|
| \`INVALID_REQUEST\` | No connections provided |
| \`DOMAIN_NOT_ALLOWED\` | A domain is not permitted for this use case |
| \`MISSING_REQUIRED_DOMAIN\` | One or more required domains are missing |
| \`CONSENT_REQUIRED\` | Banking connection lacks a granted consent with an unexpired unused receipt |
`,
  })
  @ApiHeader({
    name: 'x-correlation-id',
    required: false,
    description: 'Optional client-supplied UUID for distributed tracing (auto-generated if absent)',
  })
  @ApiBody({
    type: ScoringRequestDto,
    examples: {
      bnpl_full: {
        summary: 'BNPL — all 4 required domains',
        value: BNPL_EXAMPLE,
      },
    },
  })
  @ApiResponse({
    status: 201,
    description: 'BNPL risk assessment completed',
    content: {
      'application/json': {
        schema: { $ref: getSchemaPath(PublicScoreResponseSchema) },
        examples: { bnpl_stub: SCORING_RESPONSE_BY_USE_CASE.bnpl },
      },
    },
  })
  @ApiResponse({ status: 400, description: '`MISSING_REQUIRED_DOMAIN` | `DOMAIN_NOT_ALLOWED` | `INVALID_REQUEST` | `CONSENT_REQUIRED`' })
  @ApiResponse({ status: 401, description: 'Missing or invalid JWT' })
  @ApiResponse({
    status: 403,
    description:
      '`PRODUCT_NOT_SUBSCRIBED`: the fintech does not subscribe to this product, so no institution data was read. Subscribe at `PUT /v1/developer/fintech/subscriptions`.',
    schema: {
      example: {
        error: {
          code: 'PRODUCT_NOT_SUBSCRIBED',
          message: 'This fintech does not subscribe to bnpl. Subscribe at PUT /v1/developer/fintech/subscriptions.',
          statusCode: 403,
          correlationId: 'unknown-correlation-id',
          timestamp: '2026-08-03T08:00:00.000Z',
          path: '/v1/scoring/bnpl',
        },
      },
    },
  })
  @ApiResponse({ status: 429, description: 'Rate limit exceeded (100 req / 60 s)' })
  @ApiResponse({ status: 503, description: 'AI Core unavailable, or connector/provider export failure (PoC stub may still return degraded_domains)' })
  bnpl(
    @Body() body: ScoringRequestDto,
    @Headers('x-correlation-id') correlationHeader?: string,
  ) {
    return this.run('bnpl', body, correlationHeader);
  }

  @Post('car-loan')
  @Protected('car_loan')
  @ApiOperation({
    summary: 'Car Loan Risk Assessment & Eligibility',
    description: `
Runs credit scoring for **Car Loan** eligibility assessment.

**Required domain connections**: \`banking\`, \`bureau\`, \`fbr\`

**\`vehicleDetails\`** (optional but recommended): non-provider, application-time vehicle/collateral
data (providers.md Ch.12B) collected by the fintech from the applicant — required to compute the
Loan-to-Value ratio. No Open Finance provider can supply this.

Returns a \`riskBand\`, debt-burden ratio, and loan eligibility flag.
`,
  })
  @ApiHeader({ name: 'x-correlation-id', required: false, description: 'Optional trace UUID' })
  @ApiBody({
    type: ScoringRequestDto,
    examples: {
      car_loan_full: {
        summary: 'Car Loan — all 3 required domains',
        value: CAR_LOAN_EXAMPLE,
      },
    },
  })
  @ApiResponse({
    status: 201,
    description: 'Car Loan risk assessment completed',
    content: {
      'application/json': {
        schema: { $ref: getSchemaPath(PublicScoreResponseSchema) },
        examples: { car_loan_stub: SCORING_RESPONSE_BY_USE_CASE.car_loan },
      },
    },
  })
  @ApiResponse({ status: 400, description: '`MISSING_REQUIRED_DOMAIN` | `DOMAIN_NOT_ALLOWED` | `INVALID_REQUEST` | `CONSENT_REQUIRED`' })
  @ApiResponse({ status: 401, description: 'Missing or invalid JWT' })
  @ApiResponse({
    status: 403,
    description:
      '`PRODUCT_NOT_SUBSCRIBED`: the fintech does not subscribe to this product, so no institution data was read. Subscribe at `PUT /v1/developer/fintech/subscriptions`.',
    schema: {
      example: {
        error: {
          code: 'PRODUCT_NOT_SUBSCRIBED',
          message: 'This fintech does not subscribe to car_loan. Subscribe at PUT /v1/developer/fintech/subscriptions.',
          statusCode: 403,
          correlationId: 'unknown-correlation-id',
          timestamp: '2026-08-03T08:00:00.000Z',
          path: '/v1/scoring/car-loan',
        },
      },
    },
  })
  @ApiResponse({ status: 429, description: 'Rate limit exceeded' })
  @ApiResponse({ status: 503, description: 'AI Core or provider export path unavailable' })
  carLoan(
    @Body() body: ScoringRequestDto,
    @Headers('x-correlation-id') correlationHeader?: string,
  ) {
    return this.run('car_loan', body, correlationHeader);
  }

  @Post('home-loan')
  @Protected('home_loan')
  @ApiOperation({
    summary: 'Home Loan Risk & Debt Burden Assessment',
    description: `
Runs credit scoring for **Home Loan** risk and debt-burden analysis.

**Required domain connections**: \`banking\`, \`bureau\`, \`fbr\`, \`utility\`, \`investment\`

**\`propertyDetails\`** (optional but recommended): non-provider, application-time property/collateral
data (providers.md Ch.12C) collected by the fintech from the applicant — required to compute the
Loan-to-Value ratio. No Open Finance provider can supply this.

Returns risk band, income-to-debt ratio, and investment portfolio summary.
`,
  })
  @ApiHeader({ name: 'x-correlation-id', required: false, description: 'Optional trace UUID' })
  @ApiBody({
    type: ScoringRequestDto,
    examples: {
      home_loan_full: {
        summary: 'Home Loan — all 5 required domains',
        value: HOME_LOAN_EXAMPLE,
      },
    },
  })
  @ApiResponse({
    status: 201,
    description: 'Home Loan risk assessment completed',
    content: {
      'application/json': {
        schema: { $ref: getSchemaPath(PublicScoreResponseSchema) },
        examples: { home_loan_stub: SCORING_RESPONSE_BY_USE_CASE.home_loan },
      },
    },
  })
  @ApiResponse({ status: 400, description: '`MISSING_REQUIRED_DOMAIN` | `DOMAIN_NOT_ALLOWED` | `INVALID_REQUEST` | `CONSENT_REQUIRED`' })
  @ApiResponse({ status: 401, description: 'Missing or invalid JWT' })
  @ApiResponse({
    status: 403,
    description:
      '`PRODUCT_NOT_SUBSCRIBED`: the fintech does not subscribe to this product, so no institution data was read. Subscribe at `PUT /v1/developer/fintech/subscriptions`.',
    schema: {
      example: {
        error: {
          code: 'PRODUCT_NOT_SUBSCRIBED',
          message: 'This fintech does not subscribe to home_loan. Subscribe at PUT /v1/developer/fintech/subscriptions.',
          statusCode: 403,
          correlationId: 'unknown-correlation-id',
          timestamp: '2026-08-03T08:00:00.000Z',
          path: '/v1/scoring/home-loan',
        },
      },
    },
  })
  @ApiResponse({ status: 429, description: 'Rate limit exceeded' })
  @ApiResponse({ status: 503, description: 'AI Core or provider export path unavailable' })
  homeLoan(
    @Body() body: ScoringRequestDto,
    @Headers('x-correlation-id') correlationHeader?: string,
  ) {
    return this.run('home_loan', body, correlationHeader);
  }

  @Post('sme-lending')
  @Protected('sme_lending')
  @ApiOperation({
    summary: 'SME Lending Business Health & Credit Score',
    description: `
Runs credit scoring for **SME Lending** covering business health, tax compliance, and supply-chain activity.

**Required domain connections**: \`banking\`, \`bureau\`, \`fbr\`, \`ecommerce\`, \`utility\`

**\`applicantFinancials\`** (optional but recommended): non-provider, application-time financial
statements (providers.md Ch.12A — balance sheet, income statement, cash flow, AR/AP aging) collected
by the fintech from the applicant business. No Open Finance provider can supply this.

Returns SME risk band, revenue estimate, FBR compliance flag, and credit capacity.
`,
  })
  @ApiHeader({ name: 'x-correlation-id', required: false, description: 'Optional trace UUID' })
  @ApiBody({
    type: ScoringRequestDto,
    examples: {
      sme_lending_full: {
        summary: 'SME Lending — all 5 required domains',
        value: SME_EXAMPLE,
      },
    },
  })
  @ApiResponse({
    status: 201,
    description: 'SME Lending assessment completed',
    content: {
      'application/json': {
        schema: { $ref: getSchemaPath(PublicScoreResponseSchema) },
        examples: { sme_lending_stub: SCORING_RESPONSE_BY_USE_CASE.sme_lending },
      },
    },
  })
  @ApiResponse({ status: 400, description: '`MISSING_REQUIRED_DOMAIN` | `DOMAIN_NOT_ALLOWED` | `INVALID_REQUEST` | `CONSENT_REQUIRED`' })
  @ApiResponse({ status: 401, description: 'Missing or invalid JWT' })
  @ApiResponse({
    status: 403,
    description:
      '`PRODUCT_NOT_SUBSCRIBED`: the fintech does not subscribe to this product, so no institution data was read. Subscribe at `PUT /v1/developer/fintech/subscriptions`.',
    schema: {
      example: {
        error: {
          code: 'PRODUCT_NOT_SUBSCRIBED',
          message: 'This fintech does not subscribe to sme_lending. Subscribe at PUT /v1/developer/fintech/subscriptions.',
          statusCode: 403,
          correlationId: 'unknown-correlation-id',
          timestamp: '2026-08-03T08:00:00.000Z',
          path: '/v1/scoring/sme-lending',
        },
      },
    },
  })
  @ApiResponse({ status: 429, description: 'Rate limit exceeded' })
  @ApiResponse({ status: 503, description: 'AI Core or provider export path unavailable' })
  sme(
    @Body() body: ScoringRequestDto,
    @Headers('x-correlation-id') correlationHeader?: string,
  ) {
    return this.run('sme_lending', body, correlationHeader);
  }

  private run(
    useCase: UseCaseKey,
    body: ScoringRequestDto,
    correlationHeader?: string,
  ) {
    const correlationId = correlationHeader ?? randomUUID();
    return this.orchestrator.execute(
      useCase,
      body.customerId,
      body.dataHolderConnections,
      correlationId,
      {
        loanContext: body.loanContext,
        applicantFinancials: body.applicantFinancials,
        vehicleDetails: body.vehicleDetails,
        propertyDetails: body.propertyDetails,
      },
      body.consents,
    );
  }
}
