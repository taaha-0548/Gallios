import { Body, Controller, Get, Post, Put, UnauthorizedException, UseGuards } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Throttle } from '@nestjs/throttler';
import { ApiBearerAuth, ApiBody, ApiOperation, ApiProperty, ApiResponse, ApiTags } from '@nestjs/swagger';
import { getUseCaseKeys } from '@gallio/use-case-config';
import { CurrentDeveloper } from '../auth/current-developer.decorator';
import { DeveloperSessionGuard } from '../auth/developer-session.guard';
import { DEVELOPER_SESSION_TTL_SECONDS, DEVELOPER_SESSION_TYPE } from '../auth/token-types';
import { DEMO_DEVELOPER_EMAIL, DEMO_DEVELOPER_PASSWORD } from './demo-fintech';
import { FintechAccountsService, type DeveloperIdentity } from './fintech-accounts.service';
import { parseSubscriptions } from './subscription-validation';

/** The example Swagger shows for sign-in: the demo fintech's developer, seeded locally, so "Try it out" works. */
export const SIGN_IN_EXAMPLE = { email: DEMO_DEVELOPER_EMAIL, password: DEMO_DEVELOPER_PASSWORD };

class SignInRequestSchema {
  @ApiProperty({ example: SIGN_IN_EXAMPLE.email, description: 'The email given at sign-up, compared without regard to case.' })
  email!: string;

  @ApiProperty({
    example: SIGN_IN_EXAMPLE.password,
    description: `The password given at sign-up. Locally, the seeded demo developer's is ${DEMO_DEVELOPER_PASSWORD}.`,
  })
  password!: string;
}

class SignInResponseSchema {
  @ApiProperty({
    example: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...',
    description: 'A developer session. Send it as `Authorization: Bearer <token>` on `/v1/developer/*` calls only.',
  })
  sessionToken!: string;

  @ApiProperty({ example: DEVELOPER_SESSION_TTL_SECONDS, description: 'Session validity in seconds (8 hours)' })
  expiresIn!: number;
}

class AccountViewSchema {
  @ApiProperty({ example: '5b0c7c58-7a8f-4c36-9d2c-0f4f1c2d9a11' })
  fintechId!: string;

  @ApiProperty({ example: 'Acme Lending' })
  name!: string;

  @ApiProperty({ example: 'gal_3f9a1c52b7d04e68a1c3d5e7' })
  clientId!: string;

  @ApiProperty({ example: 'active', enum: ['active', 'disabled'] })
  status!: string;

  @ApiProperty({ example: ['bnpl', 'car_loan'], description: 'Products the fintech subscribes to.', type: [String] })
  subscriptions!: string[];

  @ApiProperty({
    example: '2026-08-03T08:00:00.000Z',
    nullable: true,
    type: String,
    description: 'When the secret was last rotated, or null if it never has been.',
  })
  lastRotatedAt!: string | null;
}

class RotationResponseSchema {
  @ApiProperty({ example: 'gal_3f9a1c52b7d04e68a1c3d5e7' })
  clientId!: string;

  @ApiProperty({
    example: 'gals_Qm2Zk9X0v7bJf3Lw8nYtR1cUo5HaPd6EsGiVxT4KzNA',
    description: 'The new secret, shown only in this response. It cannot be retrieved again, so store it now.',
  })
  clientSecret!: string;

  @ApiProperty({ example: '2026-08-03T08:00:00.000Z' })
  rotatedAt!: string;
}

class SubscriptionsRequestSchema {
  @ApiProperty({
    example: ['bnpl', 'car_loan'],
    type: [String],
    enum: getUseCaseKeys(),
    description: 'The products to subscribe to, replacing the current list. May be empty. A product listed twice counts once.',
  })
  products!: string[];
}

class SubscriptionsResponseSchema {
  @ApiProperty({ example: ['bnpl', 'car_loan'], type: [String], description: 'The products now subscribed to.' })
  subscriptions!: string[];
}

const SIGNIN_THROTTLE_TTL_MS = 60_000;
const SIGNIN_THROTTLE_DEFAULT_LIMIT = 10;

/** SIGNIN_THROTTLE_LIMIT, read per request; unset or not a positive number means the default. */
function signInLimit(): number {
  const configured = Number(process.env.SIGNIN_THROTTLE_LIMIT);
  return Number.isFinite(configured) && configured > 0 ? configured : SIGNIN_THROTTLE_DEFAULT_LIMIT;
}

function errorExample(code: string, message: string | string[], statusCode: number, path: string) {
  return {
    error: { code, message, statusCode, correlationId: 'unknown-correlation-id', timestamp: '2026-08-03T08:00:00.000Z', path },
  };
}

@ApiTags('Developer')
@Controller('v1/developer')
export class DeveloperController {
  constructor(
    private readonly fintechAccounts: FintechAccountsService,
    private readonly jwt: JwtService,
  ) {}

  // Per IP address (the throttler's default key), and stricter than the global limit: sign-in can be brute-forced.
  @Throttle({ default: { ttl: SIGNIN_THROTTLE_TTL_MS, limit: signInLimit } })
  @Post('session')
  @ApiOperation({
    summary: 'Developer sign-in',
    description: `
Signs a developer in with the email and password given at sign-up and returns a **developer session**, valid for 8
hours. Use it on the \`/v1/developer/*\` calls to see the fintech's account and rotate its secret.

A developer session and an **access token** (\`POST /v1/auth/token\`) are not interchangeable: the product API refuses a
session, and the developer calls refuse an access token.

Limited to ${SIGNIN_THROTTLE_DEFAULT_LIMIT} requests a minute per IP address (\`SIGNIN_THROTTLE_LIMIT\`); over that, the
call answers \`TOO_MANY_REQUESTS\` with a \`Retry-After\` header.

**Demo developer.** Local environments seed one for the demo fintech: \`${DEMO_DEVELOPER_EMAIL}\` / \`${DEMO_DEVELOPER_PASSWORD}\`.
It is never seeded in production.
`,
  })
  @ApiBody({ type: SignInRequestSchema, examples: { demo_developer: { summary: 'The seeded demo developer', value: SIGN_IN_EXAMPLE } } })
  @ApiResponse({ status: 201, description: 'Signed in.', type: SignInResponseSchema })
  @ApiResponse({
    status: 401,
    description: '`UNAUTHORIZED`: wrong email or password.',
    schema: { example: errorExample('UNAUTHORIZED', 'Unauthorized', 401, '/v1/developer/session') },
  })
  @ApiResponse({
    status: 429,
    description: '`TOO_MANY_REQUESTS`: too many sign-ins from this IP address. See the `Retry-After` header.',
    schema: { example: errorExample('TOO_MANY_REQUESTS', 'ThrottlerException: Too Many Requests', 429, '/v1/developer/session') },
  })
  async signIn(@Body() body: { email?: unknown; password?: unknown } | undefined) {
    const developer = await this.fintechAccounts.authenticateDeveloper(body?.email, body?.password);
    if (!developer) throw new UnauthorizedException();
    const sessionToken = this.jwt.sign(
      { typ: DEVELOPER_SESSION_TYPE, sub: developer.developerId, fintechId: developer.fintechId },
      { expiresIn: DEVELOPER_SESSION_TTL_SECONDS },
    );
    return { sessionToken, expiresIn: DEVELOPER_SESSION_TTL_SECONDS };
  }

  @Get('fintech')
  @UseGuards(DeveloperSessionGuard)
  @ApiBearerAuth('developer-session')
  @ApiOperation({
    summary: "The developer's fintech account",
    description:
      "The fintech's name, client ID, status, subscriptions and when its secret was last rotated. It never includes the secret.",
  })
  @ApiResponse({ status: 200, description: 'The account.', type: AccountViewSchema })
  @ApiResponse({
    status: 401,
    description: '`UNAUTHORIZED`: no developer session, an expired one, or an access token.',
    schema: { example: errorExample('UNAUTHORIZED', 'Unauthorized', 401, '/v1/developer/fintech') },
  })
  account(@CurrentDeveloper() developer: DeveloperIdentity) {
    return this.fintechAccounts.getAccount(developer.fintechId);
  }

  @Post('fintech/secret')
  @UseGuards(DeveloperSessionGuard)
  @ApiBearerAuth('developer-session')
  @ApiOperation({
    summary: 'Rotate the secret',
    description: `
Replaces the fintech's secret and returns the new one, **once**. Gallios stores only a hash, so it cannot be retrieved
again.

The old secret and **every access token issued before the rotation** stop working at once and answer \`UNAUTHORIZED\`.
Get a new access token with the new secret at \`POST /v1/auth/token\`. The developer session is not affected.
`,
  })
  @ApiResponse({ status: 201, description: 'Rotated. Store the new secret now.', type: RotationResponseSchema })
  @ApiResponse({
    status: 401,
    description: '`UNAUTHORIZED`: no developer session, an expired one, or an access token.',
    schema: { example: errorExample('UNAUTHORIZED', 'Unauthorized', 401, '/v1/developer/fintech/secret') },
  })
  rotateSecret(@CurrentDeveloper() developer: DeveloperIdentity) {
    return this.fintechAccounts.rotateSecret(developer.fintechId);
  }

  @Put('fintech/subscriptions')
  @UseGuards(DeveloperSessionGuard)
  @ApiBearerAuth('developer-session')
  @ApiOperation({
    summary: 'Subscribe to products',
    description: `
Replaces the list of products the fintech subscribes to. Send the whole list: a product left out is dropped, and an
empty list drops them all. The products are ${getUseCaseKeys().map((key) => `\`${key}\``).join(', ')}.

The change applies from the next call. The product API answers \`PRODUCT_NOT_SUBSCRIBED\` (403) for a product the fintech
does not subscribe to, before any institution's data is read. A new fintech subscribes to nothing.
`,
  })
  @ApiBody({
    type: SubscriptionsRequestSchema,
    examples: {
      two_products: { summary: 'Subscribe to BNPL and car loans', value: { products: ['bnpl', 'car_loan'] } },
      none: { summary: 'Drop every product', value: { products: [] } },
    },
  })
  @ApiResponse({ status: 200, description: 'The products now subscribed to.', type: SubscriptionsResponseSchema })
  @ApiResponse({
    status: 400,
    description: '`VALIDATION_FAILED`: `products` is not an array, or names a product that is not one of the four.',
    schema: {
      example: errorExample(
        'VALIDATION_FAILED',
        [`products must each be one of: ${getUseCaseKeys().join(', ')}`],
        400,
        '/v1/developer/fintech/subscriptions',
      ),
    },
  })
  @ApiResponse({
    status: 401,
    description: '`UNAUTHORIZED`: no developer session, an expired one, or an access token.',
    schema: { example: errorExample('UNAUTHORIZED', 'Unauthorized', 401, '/v1/developer/fintech/subscriptions') },
  })
  async subscribe(@CurrentDeveloper() developer: DeveloperIdentity, @Body() body: unknown) {
    const subscriptions = await this.fintechAccounts.setSubscriptions(developer.fintechId, parseSubscriptions(body));
    return { subscriptions };
  }
}
