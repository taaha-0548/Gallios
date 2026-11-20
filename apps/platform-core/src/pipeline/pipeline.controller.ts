import { Controller, Get, NotFoundException, Param, ParseUUIDPipe } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Protected } from '../auth/protected.decorator';
import { CrewPipelineClient } from './crew-pipeline.client';

/**
 * Read-only pipeline views for the frontend (SPEC 6.1: application status,
 * audit trail, admin agent status). Live progress is streamed by
 * pipeline-crew at `WS /ws/applications/{id}`.
 */
@ApiTags('Pipeline')
@ApiBearerAuth('JWT-auth')
@Controller('v1/pipeline')
export class PipelineController {
  constructor(private readonly crew: CrewPipelineClient) {}

  @Get('applications/:id')
  @Protected()
  @ApiOperation({
    summary: 'Pipeline status and step events for one application (id = correlationId)',
  })
  async application(@Param('id', new ParseUUIDPipe()) id: string) {
    const res = await this.crew.get(`/internal/pipeline/applications/${id}`);
    if (!res) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Unknown application' });
    return res;
  }

  @Get('applications/:id/audit')
  @Protected()
  @ApiOperation({
    summary: 'Hash-chained audit trail for one application (hashes and ids only, no PII)',
  })
  async audit(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.crew.get(`/internal/pipeline/applications/${id}/audit`);
  }

  @Get('audit/verify')
  @Protected()
  @ApiOperation({ summary: 'Recompute the off-chain audit hash chain and report the first broken row' })
  async verify() {
    return this.crew.get('/internal/audit/verify-chain');
  }

  @Get('agents')
  @Protected()
  @ApiOperation({ summary: 'Registered pipeline agents (role, step, retry policy)' })
  async agents() {
    return this.crew.get('/internal/pipeline/agents');
  }
}
