import {
  IsArray,
  IsDateString,
  IsOptional,
  IsString,
  ValidateIf,
} from 'class-validator';

/** At least one identity field must be present — validated in service. */
export class BaseExportQueryDto {
  @IsOptional()
  @IsString()
  cnic?: string;

  @IsOptional()
  @IsString()
  brn?: string;

  @IsOptional()
  @IsString()
  ntn?: string;

  @IsOptional()
  @IsString()
  mobile_number?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  include?: string[];

  @IsOptional()
  @IsDateString()
  start_date?: string;

  @IsOptional()
  @IsDateString()
  end_date?: string;
}

export function assertHasIdentity(dto: BaseExportQueryDto): void {
  if (!dto.cnic && !dto.brn && !dto.ntn && !dto.mobile_number) {
    throw new Error('IDENTITY_REQUIRED');
  }
}

export function pickIdentity(dto: BaseExportQueryDto): {
  kind: 'cnic' | 'brn' | 'ntn' | 'mobile';
  value: string;
} {
  if (dto.cnic) return { kind: 'cnic', value: dto.cnic };
  if (dto.brn) return { kind: 'brn', value: dto.brn };
  if (dto.ntn) return { kind: 'ntn', value: dto.ntn };
  if (dto.mobile_number) return { kind: 'mobile', value: dto.mobile_number };
  throw new Error('IDENTITY_REQUIRED');
}

export function wantsInclude(dto: BaseExportQueryDto, name: string): boolean {
  if (!dto.include?.length) return true;
  return dto.include.includes(name);
}
