import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsInt, IsNotEmpty, IsObject, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { APPLICATION_STATUSES, APPLICATION_USE_CASES } from '../application.entity';
import type { ApplicationStatus, ApplicationUseCase } from '../application.entity';

export const APPLICATION_SEGMENTS = ['corporate', 'cross_sell', 'new_to_bank', 'hnw'] as const;

export class CreateApplicationDto {
  @ApiProperty({ enum: APPLICATION_USE_CASES, example: 'car_loan', description: 'Which of the four products the loan is for' })
  @IsIn(APPLICATION_USE_CASES)
  useCase!: ApplicationUseCase;

  @ApiProperty({ example: 'Kashif Iqbal' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  applicantName!: string;

  @ApiProperty({ example: '99969-9939104-4', description: 'CNIC, or the business registration number for SME lending' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  customerId!: string;

  @ApiProperty({ enum: APPLICATION_SEGMENTS, example: 'new_to_bank' })
  @IsIn(APPLICATION_SEGMENTS)
  segment!: string;

  @ApiProperty({ example: 1500000 })
  @IsInt()
  @Min(1)
  amountPKR!: number;

  @ApiProperty({ example: 36 })
  @IsInt()
  @Min(1)
  @Max(360)
  tenureMonths!: number;

  @ApiProperty({
    description:
      'The intake form as entered (applicant, residence, employment, income, exposure, request, declarations) and, under ' +
      '`productDetails`, what the chosen product needs: `vehicleDetails` (car_loan), `propertyDetails` (home_loan), ' +
      '`applicantFinancials` plus `businessDetails` (sme_lending).',
  })
  @IsObject()
  payload!: Record<string, unknown>;
}

export class UpdateApplicationDto {
  @ApiPropertyOptional({ enum: APPLICATION_STATUSES })
  @IsOptional()
  @IsIn(APPLICATION_STATUSES)
  status?: ApplicationStatus;

  @ApiPropertyOptional({ example: 'Aisha K.', nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  assignedTo?: string | null;
}
