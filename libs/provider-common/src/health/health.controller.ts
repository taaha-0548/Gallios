import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';

@ApiTags('Health')
@Controller('health')
export class HealthController {
  @Get()
  @ApiOperation({ summary: 'Liveness check' })
  health() {
    return { status: 'ok', providerId: process.env.PROVIDER_ID ?? 'unknown' };
  }
}
