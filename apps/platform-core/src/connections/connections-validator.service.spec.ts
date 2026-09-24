import { BadRequestException } from '@nestjs/common';
import { ConnectionsValidatorService } from './connections-validator.service';

describe('ConnectionsValidatorService', () => {
  let validator: ConnectionsValidatorService;

  beforeEach(() => {
    validator = new ConnectionsValidatorService();
  });

  it('should validate complete valid connection list for BNPL', () => {
    const connections = [
      { domain: 'banking' as const, institutionId: 'hbl' },
      { domain: 'wallet' as const, institutionId: 'jazzcash' },
      { domain: 'bureau' as const, institutionId: 'datacheck' },
      { domain: 'telco' as const, institutionId: 'jazz' },
    ];
    const result = validator.validate('bnpl', connections);
    expect(result).toHaveLength(4);
    expect(result).toEqual(connections);
  });

  it('should deduplicate identical domain and institutionId pairs', () => {
    const connections = [
      { domain: 'banking' as const, institutionId: 'hbl' },
      { domain: 'banking' as const, institutionId: 'hbl' },
      { domain: 'wallet' as const, institutionId: 'jazzcash' },
      { domain: 'bureau' as const, institutionId: 'datacheck' },
      { domain: 'telco' as const, institutionId: 'jazz' },
    ];
    const result = validator.validate('bnpl', connections);
    expect(result).toHaveLength(4);
  });

  it('should throw INVALID_REQUEST when connections list is empty', () => {
    expect(() => validator.validate('bnpl', [])).toThrow(BadRequestException);
  });

  it('should throw DOMAIN_NOT_ALLOWED when extra domain not in use case is sent', () => {
    const connections = [
      { domain: 'banking' as const, institutionId: 'hbl' },
      { domain: 'wallet' as const, institutionId: 'jazzcash' },
      { domain: 'bureau' as const, institutionId: 'datacheck' },
      { domain: 'telco' as const, institutionId: 'jazz' },
      { domain: 'ecommerce' as const, institutionId: 'daraz' }, // not allowed in BNPL
    ];
    expect(() => validator.validate('bnpl', connections)).toThrow(
      BadRequestException,
    );
  });

  it('should throw MISSING_REQUIRED_DOMAIN when a required domain is omitted', () => {
    const connections = [
      { domain: 'banking' as const, institutionId: 'hbl' },
      { domain: 'wallet' as const, institutionId: 'jazzcash' },
      { domain: 'bureau' as const, institutionId: 'datacheck' },
      // missing telco
    ];
    expect(() => validator.validate('bnpl', connections)).toThrow(
      BadRequestException,
    );
  });
});
