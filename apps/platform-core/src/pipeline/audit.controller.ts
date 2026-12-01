import {
  Controller,
  DefaultValuePipe,
  Get,
  HttpCode,
  Post,
  NotFoundException,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Protected } from '../auth/protected.decorator';
import { CrewPipelineClient } from './crew-pipeline.client';

/**
 * Audit ledger API (SPEC 3.7) for the auditor pages: per-event records with Merkle
 * proof + on-chain anchor, a "Verify" check (green / amber / red), the per-application
 * trail and a ledger explorer. Hashes and ids only, never PII.
 */
@ApiTags('Audit')
@ApiBearerAuth('JWT-auth')
@Controller('v1/audit')
export class AuditController {
  constructor(private readonly crew: CrewPipelineClient) {}

  @Get('records/:eventId')
  @Protected()
  @ApiOperation({ summary: 'One audit event: hashes, Merkle proof, batch and anchor transaction' })
  async record(@Param('eventId', new ParseUUIDPipe()) eventId: string) {
    const res = await this.crew.get(`/internal/audit/records/${eventId}`);
    if (!res) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Unknown audit event' });
    return res;
  }

  @Get('verify/:eventId')
  @Protected()
  @ApiOperation({
    summary: 'Verify one audit event against the hash chain and the on-chain anchor',
    description:
      '`status`: **verified** (green) | **pending_anchor** (amber, not in a mined batch yet) | ' +
      '**mismatch** (red, with `reason`) | **chain_unavailable**. `checks` lists row_integrity, ' +
      'chain_link, merkle_proof and onchain (the contract itself validates the proof).',
  })
  async verify(@Param('eventId', new ParseUUIDPipe()) eventId: string) {
    const res = await this.crew.get(`/internal/audit/verify/${eventId}`);
    if (!res) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Unknown audit event' });
    return res;
  }

  @Get('applications/:id/trail')
  @Protected()
  @ApiOperation({ summary: 'Ordered audit events for one application (id = correlationId) with anchor fields' })
  async trail(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.crew.get(`/internal/pipeline/applications/${id}/audit`);
  }

  @Get('ledger')
  @Protected()
  @ApiOperation({ summary: 'Ledger status: mode, chain (block, batch count, latest head), anchor worker, backlog' })
  async ledger() {
    return this.crew.get('/internal/audit/ledger');
  }

  @Get('ledger/batches')
  @Protected()
  @ApiOperation({ summary: 'Recent anchored Merkle batches (ledger explorer)' })
  async batches(@Query('limit', new DefaultValuePipe(50), ParseIntPipe) limit: number) {
    return this.crew.get(`/internal/audit/ledger/batches?limit=${Math.min(Math.max(limit, 1), 500)}`);
  }

  @Get('ledger/verify')
  @Protected()
  @ApiOperation({ summary: 'Re-check every anchored batch against the chain; lists tampered batches (tamper alerts)' })
  async verifyLedger() {
    return this.crew.get('/internal/audit/ledger/verify');
  }

  @Get('ledger/alerts')
  @Protected()
  @ApiOperation({
    summary: 'Tamper alerts published on-chain by the AUDITOR (AuditLedger.raiseTamperAlert)',
    description: 'Raised automatically when a verify call or the periodic scan finds a mismatch; one per finding.',
  })
  async alerts(@Query('limit', new DefaultValuePipe(50), ParseIntPipe) limit: number) {
    return this.crew.get(`/internal/audit/ledger/alerts?limit=${Math.min(Math.max(limit, 1), 500)}`);
  }

  @Post('ledger/scan')
  @HttpCode(200)
  @Protected()
  @ApiOperation({ summary: 'Run the tamper scan now (normally every LEDGER_TAMPER_SCAN_INTERVAL_S)' })
  async scan() {
    return this.crew.post('/internal/audit/ledger/scan');
  }
}

/** Model registry view (SPEC 6.1): versions, artefact/training-data hashes, on-chain registration. */
@ApiTags('Audit')
@ApiBearerAuth('JWT-auth')
@Controller('v1/models')
export class ModelsController {
  constructor(private readonly crew: CrewPipelineClient) {}

  @Get()
  @Protected()
  @ApiOperation({
    summary: 'Registered model versions with SHA-256 of artefact + training data, live integrity check and anchor tx',
  })
  async list() {
    return this.crew.get('/internal/models');
  }
}
