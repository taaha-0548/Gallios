import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { JwtAuthGuard } from './jwt-auth.guard';

describe('JwtAuthGuard', () => {
  let guard: JwtAuthGuard;
  let jwtService: JwtService;

  beforeEach(() => {
    jwtService = new JwtService({ secret: 'test-secret' });
    guard = new JwtAuthGuard(jwtService);
  });

  function createMockContext(authorizationHeader?: string): ExecutionContext {
    const req: { headers: { authorization?: string }; fintech?: unknown } = {
      headers: {
        authorization: authorizationHeader,
      },
    };
    return {
      switchToHttp: () => ({
        getRequest: () => req,
      }),
    } as unknown as ExecutionContext;
  }

  it('should allow the request and attach the calling fintech for a valid Bearer token', () => {
    const validToken = jwtService.sign({ sub: 'fintech-1', fintechId: 'fintech-1', clientId: 'dev-partner' });
    const context = createMockContext(`Bearer ${validToken}`);

    const canActivate = guard.canActivate(context);
    expect(canActivate).toBe(true);

    const req = context.switchToHttp().getRequest();
    expect(req.fintech).toEqual({ id: 'fintech-1', clientId: 'dev-partner' });
  });

  it('should throw UnauthorizedException for a signed token that names no fintech', () => {
    const context = createMockContext(`Bearer ${jwtService.sign({ sub: 'dev-partner' })}`);
    expect(() => guard.canActivate(context)).toThrow(UnauthorizedException);
  });

  it('should throw UnauthorizedException when authorization header is missing', () => {
    const context = createMockContext(undefined);
    expect(() => guard.canActivate(context)).toThrow(UnauthorizedException);
  });

  it('should throw UnauthorizedException when token does not start with Bearer', () => {
    const context = createMockContext('Basic dXNlcjpwYXNz');
    expect(() => guard.canActivate(context)).toThrow(UnauthorizedException);
  });

  it('should throw UnauthorizedException when token is invalid or expired', () => {
    const context = createMockContext('Bearer invalid-jwt-token');
    expect(() => guard.canActivate(context)).toThrow(UnauthorizedException);
  });
});
