import {
  Body,
  Controller,
  Post,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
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
    description: 'Partner client ID (set via AUTH_CLIENT_ID env var, default: dev-partner)',
  })
  clientId!: string;

  @ApiProperty({
    example: 'dev-secret-change-me',
    description: 'Partner client secret (set via AUTH_CLIENT_SECRET env var)',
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
  constructor(private readonly jwt: JwtService) {}

  @Post('token')
  @ApiOperation({
    summary: 'Obtain Partner JWT Access Token',
    description: `
Issues a short-lived **JWT** (1 hour) for a registered partner client.

The token must be passed as \`Authorization: Bearer <token>\` on all \`/v1/scoring/*\` endpoints.

**Default dev credentials** (change in production via env vars):
- \`clientId\`: \`dev-partner\`
- \`clientSecret\`: \`dev-secret-change-me\`

**Environment variables**:
| Var | Default | Purpose |
|-----|---------|---------|
| \`AUTH_CLIENT_ID\` | \`dev-partner\` | Expected client identifier |
| \`AUTH_CLIENT_SECRET\` | \`dev-secret-change-me\` | Expected client secret |
| \`JWT_SECRET\` | \`change-me-local-only\` | HMAC-SHA256 signing key |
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
    description: 'Invalid clientId or clientSecret',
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
  token(@Body() body: { clientId?: string; clientSecret?: string }) {
    const id = process.env.AUTH_CLIENT_ID ?? 'dev-partner';
    const secret = process.env.AUTH_CLIENT_SECRET ?? 'dev-secret-change-me';
    if (body.clientId !== id || body.clientSecret !== secret) {
      throw new UnauthorizedException();
    }
    const accessToken = this.jwt.sign({ sub: body.clientId });
    return { accessToken, expiresIn: 3600 };
  }
}
