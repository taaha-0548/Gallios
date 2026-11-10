import {
  Body,
  Controller,
  Post,
  UnauthorizedException,
} from '@nestjs/common';
import { FintechAccountsService } from '../fintech-accounts/fintech-accounts.service';
import { JwtService } from '@nestjs/jwt';
import { ACCESS_TOKEN_TTL_SECONDS, ACCESS_TOKEN_TYPE } from './token-types';
import {
  ApiBody,
  ApiOperation,
  ApiProperty,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';

// ── Schema classes ─────────────────────────────────────────────────────────

class TokenRequestSchema {
  @ApiProperty({
    example: 'dev-partner',
    description: "The fintech's client ID. Locally, the seeded demo fintech's is dev-partner.",
  })
  clientId!: string;

  @ApiProperty({
    example: 'dev-secret-change-me',
    description: "The fintech's client secret. Locally, the seeded demo fintech's is dev-secret-change-me.",
  })
  clientSecret!: string;
}

class TokenResponseSchema {
  @ApiProperty({
    example: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...',
    description: 'Signed JWT — pass as Authorization: Bearer <token> on all /v1/scoring/* calls',
  })
  accessToken!: string;

  @ApiProperty({ example: 3600, description: 'Token validity in seconds (1 hour)' })
  expiresIn!: number;
}

// ── Controller ─────────────────────────────────────────────────────────────

@ApiTags('Auth')
@Controller('v1/auth')
export class AuthController {
  constructor(
    private readonly jwt: JwtService,
    private readonly fintechAccounts: FintechAccountsService,
  ) {}

  @Post('token')
  @ApiOperation({
    summary: 'Obtain Partner JWT Access Token',
    description: `
Issues a short-lived **JWT** (1 hour) for a fintech, in exchange for the fintech's own credentials.

The token must be passed as \`Authorization: Bearer <token>\` on all \`/v1/scoring/*\` endpoints.

**Demo fintech.** Local environments seed one on start-up with the credentials below. Hosted environments seed it
from \`DEMO_FINTECH_CLIENT_ID\` / \`DEMO_FINTECH_CLIENT_SECRET\`, and never with these:
- \`clientId\`: \`dev-partner\`
- \`clientSecret\`: \`dev-secret-change-me\`

\`JWT_SECRET\` (default \`change-me-local-only\`) is the HMAC-SHA256 signing key.
`,
  })
  @ApiBody({
    type: TokenRequestSchema,
    examples: {
      dev_credentials: {
        summary: 'Default dev credentials',
        value: { clientId: 'dev-partner', clientSecret: 'dev-secret-change-me' },
      },
    },
  })
  @ApiResponse({
    status: 201,
    description: 'JWT access token issued successfully',
    type: TokenResponseSchema,
  })
  @ApiResponse({
    status: 401,
    description: 'Wrong clientId or clientSecret',
    schema: {
      example: {
        error: {
          code: 'UNAUTHORIZED',
          message: 'Unauthorized',
          statusCode: 401,
          correlationId: 'unknown-correlation-id',
          timestamp: '2026-08-03T08:00:00.000Z',
          path: '/v1/auth/token',
        },
      },
    },
  })
  async token(@Body() body: { clientId?: string; clientSecret?: string }) {
    const fintech = await this.fintechAccounts.authenticate(body.clientId, body.clientSecret);
    if (!fintech) {
      throw new UnauthorizedException();
    }
    const accessToken = this.jwt.sign(
      {
        typ: ACCESS_TOKEN_TYPE,
        sub: fintech.id,
        fintechId: fintech.id,
        clientId: fintech.clientId,
        credentialsVersion: fintech.credentialsVersion,
      },
      { expiresIn: ACCESS_TOKEN_TTL_SECONDS },
    );
    return { accessToken, expiresIn: ACCESS_TOKEN_TTL_SECONDS };
  }
}
