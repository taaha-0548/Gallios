import { UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { AuthController } from './auth.controller';

describe('AuthController', () => {
  let controller: AuthController;
  let jwtService: JwtService;

  beforeEach(() => {
    jwtService = new JwtService({ secret: 'test-secret' });
    controller = new AuthController(jwtService);
  });

  it('should issue an accessToken and expiresIn for valid client credentials', () => {
    const result = controller.token({
      clientId: 'dev-partner',
      clientSecret: 'dev-secret-change-me',
    });

    expect(result).toHaveProperty('accessToken');
    expect(result).toHaveProperty('expiresIn', 3600);
    expect(typeof result.accessToken).toBe('string');
  });

  it('should throw UnauthorizedException for invalid clientId', () => {
    expect(() =>
      controller.token({
        clientId: 'invalid-client',
        clientSecret: 'dev-secret-change-me',
      }),
    ).toThrow(UnauthorizedException);
  });

  it('should throw UnauthorizedException for invalid clientSecret', () => {
    expect(() =>
      controller.token({
        clientId: 'dev-partner',
        clientSecret: 'wrong-secret',
      }),
    ).toThrow(UnauthorizedException);
  });

  it('should throw UnauthorizedException for empty body', () => {
    expect(() => controller.token({})).toThrow(UnauthorizedException);
  });
});
