import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsNotEmpty,
  IsOptional,
  IsString,
  ValidateNested,
} from 'class-validator';
import { DataHolderConnectionDto, ScoringConsentDto } from '../../scoring/dto/scoring-request.dto';

/** Body of POST /internal/pipeline/consent/verify (called by the Consent Agent). */
export class VerifyConsentDto {
  @IsOptional()
  @IsString()
  correlationId?: string;

  @IsString()
  @IsNotEmpty()
  customerId!: string;

  @IsArray()
  @ArrayMaxSize(32)
  @ValidateNested({ each: true })
  @Type(() => DataHolderConnectionDto)
  connections!: DataHolderConnectionDto[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(32)
  @ValidateNested({ each: true })
  @Type(() => ScoringConsentDto)
  consents?: ScoringConsentDto[];
}

/** Body of POST /internal/pipeline/consent/receipts/consume (called by the Aggregation Agent). */
export class ConsumeReceiptsDto {
  @IsArray()
  @ArrayMaxSize(32)
  @IsString({ each: true })
  receipts!: string[];
}
