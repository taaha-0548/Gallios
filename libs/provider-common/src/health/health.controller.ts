import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';

// A platform's health probe hits this every few seconds; rate-limiting it gets the instance restarted.
@SkipThrottle()
@ApiTags('Health')
@Controller('health')
export class HealthController {
  @Get()
  @ApiOperation({ summary: 'Liveness check' })
  health() {
    return { status: 'ok', providerId: process.env.PROVIDER_ID ?? 'unknown' };
  }
}
