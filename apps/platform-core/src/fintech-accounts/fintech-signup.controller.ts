import { Body, Controller, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiBody, ApiOperation, ApiProperty, ApiResponse, ApiTags } from '@nestjs/swagger';
import { FintechAccountsService } from './fintech-accounts.service';
import { PASSWORD_MIN_LENGTH, parseSignUp } from './signup-validation';

/** The example Swagger shows. It passes validation as it stands, so "Try it out" works (once per email). */
export const SIGN_UP_EXAMPLE = {
  name: 'Acme Lending',
  email: 'dev@acme-lending.example',
  password: 'a-long-enough-password',
};

class SignUpRequestSchema {
  @ApiProperty({ example: SIGN_UP_EXAMPLE.name, description: "The fintech's name (at most 120 characters)." })
  name!: string;

  @ApiProperty({
    example: SIGN_UP_EXAMPLE.email,
    description: "The developer's email. Unique across Gallios, compared without regard to case.",
  })
  email!: string;

  @ApiProperty({
    example: SIGN_UP_EXAMPLE.password,
    minLength: PASSWORD_MIN_LENGTH,
    description: `At least ${PASSWORD_MIN_LENGTH} characters, at most 72 bytes.`,
  })
  password!: string;
}

class SignUpResponseSchema {
  @ApiProperty({ example: '5b0c7c58-7a8f-4c36-9d2c-0f4f1c2d9a11' })
  fintechId!: string;

  @ApiProperty({ example: 'gal_3f9a1c52b7d04e68a1c3d5e7', description: 'Public. Send it with the secret to POST /v1/auth/token.' })
  clientId!: string;

  @ApiProperty({
    example: 'gals_Qm2Zk9X0v7bJf3Lw8nYtR1cUo5HaPd6EsGiVxT4KzNA',
    description: 'Shown only in this response. It cannot be retrieved again, so store it now.',
  })
  clientSecret!: string;
}

const SIGNUP_THROTTLE_TTL_MS = 60_000;
const SIGNUP_THROTTLE_DEFAULT_LIMIT = 10;

/** SIGNUP_THROTTLE_LIMIT, read per request; unset or not a positive number means the default. */
function signUpLimit(): number {
  const configured = Number(process.env.SIGNUP_THROTTLE_LIMIT);
  return Number.isFinite(configured) && configured > 0 ? configured : SIGNUP_THROTTLE_DEFAULT_LIMIT;
}

function errorExample(code: string, message: string | string[], statusCode: number) {
  return {
    error: {
      code,
      message,
      statusCode,
      correlationId: 'unknown-correlation-id',
      timestamp: '2026-08-03T08:00:00.000Z',
      path: '/v1/fintechs',
    },
  };
}

@ApiTags('Fintechs')
@Controller('v1/fintechs')
export class FintechSignupController {
  constructor(private readonly fintechAccounts: FintechAccountsService) {}

  // Per IP address (the throttler's default key), and stricter than the global limit: sign-up creates accounts.
  @Throttle({
    default: {
      ttl: SIGNUP_THROTTLE_TTL_MS,
      limit: signUpLimit,
    },
  })
  @Post()
  @ApiOperation({
    summary: 'Sign a fintech up',
    description: `
Creates a fintech with its developer and **sandbox credentials**. No product is needed: subscriptions come later.

The \`clientSecret\` is shown **once**, in this response. Gallios stores only a hash of it, so it cannot be retrieved
again. Exchange the credentials for an access token at \`POST /v1/auth/token\`.

Limited to ${SIGNUP_THROTTLE_DEFAULT_LIMIT} requests a minute per IP address (\`SIGNUP_THROTTLE_LIMIT\`); over that, the
call answers \`TOO_MANY_REQUESTS\` with a \`Retry-After\` header.
`,
  })
  @ApiBody({
    type: SignUpRequestSchema,
    examples: { sign_up: { summary: 'A new fintech', value: SIGN_UP_EXAMPLE } },
  })
  @ApiResponse({ status: 201, description: 'Fintech created. Store the secret now.', type: SignUpResponseSchema })
  @ApiResponse({
    status: 400,
    description: '`VALIDATION_FAILED`: a missing name, a malformed email or a password under 10 characters. `message` lists each wrong field, starting with its name.',
    schema: {
      example: errorExample(
        'VALIDATION_FAILED',
        ['email must be a valid email address', 'password must be at least 10 characters'],
        400,
      ),
    },
  })
  @ApiResponse({
    status: 409,
    description: '`EMAIL_TAKEN`: that email is already registered.',
    schema: { example: errorExample('EMAIL_TAKEN', 'That email is already registered', 409) },
  })
  @ApiResponse({
    status: 429,
    description: '`TOO_MANY_REQUESTS`: too many sign-ups from this IP address. See the `Retry-After` header.',
    schema: { example: errorExample('TOO_MANY_REQUESTS', 'ThrottlerException: Too Many Requests', 429) },
  })
  async signUp(@Body() body: unknown): Promise<SignUpResponseSchema> {
    return this.fintechAccounts.signUp(parseSignUp(body));
  }
}
