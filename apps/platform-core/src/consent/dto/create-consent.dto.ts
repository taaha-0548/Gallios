import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';
import { DATA_DOMAIN_KEYS, type DataDomainKey } from '@gallio/connector-contracts';

export class CreateConsentDto {
  @ApiProperty({ example: '42101-1234567-1' })
  @IsString()
  @IsNotEmpty()
  customerId!: string;

  @ApiProperty({
    example: 'hbl',
    description: 'Institution registry key (generic; not a bank-specific SDK id)',
  })
  @IsString()
  @IsNotEmpty()
  institutionId!: string;

  @ApiProperty({ example: 'banking', enum: DATA_DOMAIN_KEYS })
  @IsString()
  @IsIn(DATA_DOMAIN_KEYS)
  domain!: DataDomainKey;

  @ApiProperty({ example: 'car_loan' })
  @IsString()
  @IsNotEmpty()
  useCase!: string;

  @ApiProperty({
    example: ['accounts.read', 'transactions.read'],
    type: [String],
  })
  @IsArray()
  @ArrayMinSize(1)
  @IsString({ each: true })
  scopes!: string[];

  @ApiProperty({ example: 'credit_assessment' })
  @IsString()
  @IsNotEmpty()
  purpose!: string;

  @ApiPropertyOptional({
    example: 172800,
    description: 'Override pending TTL in seconds (default CONSENT_PENDING_TTL_SECONDS / 48h)',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  pendingTtlSeconds?: number;
}
