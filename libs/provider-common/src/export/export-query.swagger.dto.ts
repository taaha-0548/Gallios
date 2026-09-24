import { ApiPropertyOptional } from '@nestjs/swagger';

/**
 * Base OpenAPI body for POST /api/export.
 * Live `/docs` patches **domain-specific** `include` enum + examples per provider container.
 * Master catalog (all domains): `docs/openapi.yaml`.
 */
export class ExportQuerySwaggerDto {
  @ApiPropertyOptional({
    example: '42101-1234567-1',
    description: 'Individual CNIC — at least one identity field required (domain-specific)',
  })
  cnic?: string;

  @ApiPropertyOptional({
    example: 'BRN-424012222224',
    description: 'Business registration number',
  })
  brn?: string;

  @ApiPropertyOptional({ example: '4210112345671', description: 'Tax NTN (FBR)' })
  ntn?: string;

  @ApiPropertyOptional({ example: '0300-1234567', description: 'Mobile (wallet/telco)' })
  mobile_number?: string;

  @ApiPropertyOptional({
    type: [String],
    description:
      'Data slices to include. **Allowed values are domain-specific** (see Examples dropdown on this route). ' +
      'Response only contains listed sections (+ identity).',
  })
  include?: string[];

  @ApiPropertyOptional({
    example: '2025-08-05',
    format: 'date',
    description: 'Historical filter from (bank/wallet where supported)',
  })
  start_date?: string;

  @ApiPropertyOptional({ example: '2026-08-05', format: 'date', description: 'Historical filter to' })
  end_date?: string;
}
