import { ApiProperty } from '@nestjs/swagger';
import { IsIn, IsNotEmpty, IsString } from 'class-validator';
import { DATA_DOMAIN_KEYS, type DataDomainKey } from '@gallio/connector-contracts';

export class FindLatestConsentQueryDto {
  @ApiProperty({ example: '42101-1234567-1' })
  @IsString()
  @IsNotEmpty()
  customerId!: string;

  @ApiProperty({ example: 'hbl' })
  @IsString()
  @IsNotEmpty()
  institutionId!: string;

  @ApiProperty({ example: 'banking', enum: DATA_DOMAIN_KEYS })
  @IsString()
  @IsIn(DATA_DOMAIN_KEYS)
  domain!: DataDomainKey;
}
