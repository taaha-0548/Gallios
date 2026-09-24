import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiCreatedResponse,
  ApiHeader,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiSecurity,
  ApiTags,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { Protected } from '../auth/protected.decorator';
import { StaffJwtAuthGuard } from '../staff-auth/staff-jwt-auth.guard';
import type { StaffIdentity } from '../staff-auth/staff-auth.service';
import { BankCallbackGuard } from './bank-callback.guard';
import { ConsentService } from './consent.service';
import { CreateConsentDto } from './dto/create-consent.dto';
import { AuthorizeConsentDto } from './dto/authorize-consent.dto';
import { FindLatestConsentQueryDto } from './dto/find-latest-consent-query.dto';

@ApiTags('Consent')
@Controller('v1/consents')
export class ConsentController {
  constructor(private readonly consents: ConsentService) {}

  @Post()
  @Protected()
  @UseGuards(StaffJwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @ApiHeader({ name: 'x-staff-token', required: true, description: 'Staff JWT from POST /v1/staff-auth/login' })
  @ApiOperation({
    summary: 'Create a pending banking consent',
    description:
      'Stores Consent(status=pending) and asks the stub bank to start its OTP flow. ' +
      '`authorizeUrl` is on the **bank origin** (customer device), not this API or connector-stubs. ' +
      'Pending expiry defaults to ~48h. Requires both a partner JWT and a staff JWT — ' +
      'the staff member is attributed to the consent for audit purposes.',
  })
  @ApiBody({ type: CreateConsentDto })
  @ApiCreatedResponse({
    description: 'Pending consent created',
    schema: {
      example: {
        consentId: 'cns-uuid',
        status: 'pending',
        authorizeUrl:
          'http://localhost:3001/consent/authorize?consentId=cns-uuid',
        expiresAt: '2026-08-28T13:00:00.000Z',
      },
    },
  })
  @ApiResponse({ status: 400, description: '`INVALID_REQUEST` | `BANK_UNAVAILABLE`' })
  @ApiResponse({ status: 401, description: 'Missing/invalid partner JWT or staff token' })
  create(
    @Body() body: CreateConsentDto,
    @Req() req: Request & { staffUser: StaffIdentity },
  ) {
    return this.consents.create(body, req.staffUser.id);
  }

  @Get()
  @Protected()
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary: 'Find the most recent consent for a customer + institution + domain',
    description:
      'Lets the frontend rediscover an in-flight or granted consentId after losing it ' +
      'client-side (e.g. a page refresh) instead of firing a duplicate create(). ' +
      'Returns null when no consent has ever been requested for this combination.',
  })
  @ApiOkResponse({ description: 'Latest matching consent, or null' })
  findLatest(@Query() query: FindLatestConsentQueryDto) {
    return this.consents.findLatest(query.customerId, query.institutionId, query.domain);
  }

  @Get(':id')
  @Protected()
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary: 'Read consent status',
    description:
      'Returns current status. Pending consents past pendingExpiresAt are marked expired (lazy).',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({
    schema: {
      example: {
        consentId: 'cns-uuid',
        status: 'pending',
        institutionId: 'hbl',
        domain: 'banking',
      },
    },
  })
  @ApiResponse({ status: 404, description: 'Consent not found' })
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.consents.getById(id);
  }

  @Post(':id/authorize')
  @UseGuards(BankCallbackGuard)
  @ApiSecurity('bank-callback')
  @ApiHeader({
    name: 'x-bank-callback-secret',
    required: true,
    description: 'Shared secret (CONSENT_CALLBACK_SECRET). Called by the bank, not the partner.',
  })
  @ApiOperation({
    summary: 'Bank callback after customer Allow / Deny',
    description:
      'Invoked by bank-service after stub OTP. Partner JWT is not accepted. ' +
      'verified=true → granted + GrantEvent + AccessReceipt. verified=false → denied.',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiBody({ type: AuthorizeConsentDto })
  @ApiOkResponse({ description: 'Consent updated; receipt present when granted' })
  @ApiResponse({ status: 401, description: 'Invalid bank callback secret' })
  authorize(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: AuthorizeConsentDto,
  ) {
    return this.consents.authorize(id, body);
  }

  @Post(':id/revoke')
  @Protected()
  @UseGuards(StaffJwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @ApiHeader({ name: 'x-staff-token', required: true, description: 'Staff JWT from POST /v1/staff-auth/login' })
  @ApiOperation({
    summary: 'Revoke a consent',
    description:
      'Sets status=revoked regardless of prior status (idempotent if already revoked). ' +
      'Platform scoring refuses immediately. Connector/bank still accept an already-issued ' +
      'receipt JWT until exp — see KL-CONSENT-001. Requires both a partner JWT and a staff JWT.',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ description: 'Consent revoked' })
  revoke(@Param('id', ParseUUIDPipe) id: string) {
    return this.consents.revoke(id);
  }
}
