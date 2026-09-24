import {
  BadRequestException,
  Body,
  Controller,
  HttpCode,
  NotFoundException,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOperation,
  ApiSecurity,
  ApiTags,
  ApiUnauthorizedResponse,
  ApiTooManyRequestsResponse,
  ApiForbiddenResponse,
} from '@nestjs/swagger';
import { ApiKeyGuard } from '../auth/api-key.guard.js';
import { ConsentReceiptGuard } from '../consent-stub/consent-receipt.guard.js';
import { BaseExportQueryDto } from './export-query.dto.js';
import { ExportQuerySwaggerDto } from './export-query.swagger.dto.js';
import { DomainExportService } from './domain-export.service.js';

@ApiTags('Export')
@ApiSecurity('x-api-key')
@Controller()
export class ExportController {
  constructor(private readonly exportService: DomainExportService) {}

  @Post('api/export')
  @HttpCode(201)
  @UseGuards(ApiKeyGuard, ConsentReceiptGuard)
  @ApiOperation({
    summary: 'Export customer data (Gallios Open Finance)',
    description:
      'Returns provider identity and requested data slices. **Swagger on this page is patched per domain:** ' +
      '`include[]` enum, multiple request/response examples (full vs minimal). ' +
      'All domains: `docs/openapi.yaml`. ' +
      'Banking also requires header `x-consent-receipt` (AccessReceipt JWT).',
  })
  @ApiBody({ type: ExportQuerySwaggerDto })
  @ApiCreatedResponse({
    description: 'Export payload (provider_id, provider_name, identity, included relations)',
    schema: {
      type: 'object',
      additionalProperties: true,
      example: {
        provider_id: 'BANK001',
        provider_name: 'HBL',
        identity: { cnic: '42101-1234567-1' },
        accounts: [],
      },
    },
  })
  @ApiBadRequestResponse({ description: 'No identity field (cnic, brn, ntn, mobile_number)' })
  @ApiUnauthorizedResponse({ description: 'Missing or invalid x-api-key' })
  @ApiForbiddenResponse({
    description:
      'Banking only: missing/invalid/expired x-consent-receipt. Body includes denialReason: consent_missing | expired.',
  })
  @ApiNotFoundResponse({ description: 'Identity not found in this provider database' })
  @ApiTooManyRequestsResponse({ description: 'Throttler limit exceeded (429)' })
  async export(@Body() body: BaseExportQueryDto & ExportQuerySwaggerDto) {
    try {
      return await this.exportService.export(body);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      if (msg === 'IDENTITY_REQUIRED') {
        throw new BadRequestException(
          'Must provide at least one identity identifier (cnic, brn, ntn, or mobile_number)',
        );
      }
      if (msg === 'NOT_FOUND') {
        throw new NotFoundException('No records found for the given identifier');
      }
      throw e;
    }
  }
}
