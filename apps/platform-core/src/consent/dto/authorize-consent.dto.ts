import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsObject, IsOptional } from 'class-validator';

export class AuthorizeConsentDto {
  @ApiProperty({
    example: true,
    description: 'true = customer allowed at the bank; false = denied / locked',
  })
  @IsBoolean()
  verified!: boolean;

  @ApiPropertyOptional({
    description: 'Method-specific detail stored on GrantEvent.metadata when verified',
    example: { otpVerifiedAt: '2026-08-26T13:00:00.000Z' },
  })
  @IsOptional()
  @IsObject()
  metadata?: Record<string, unknown>;
}
