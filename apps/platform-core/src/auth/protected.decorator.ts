import { UseGuards, applyDecorators } from '@nestjs/common';
import { JwtAuthGuard } from './jwt-auth.guard';

export function Protected() {
  return applyDecorators(UseGuards(JwtAuthGuard));
}
