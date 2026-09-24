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
    const req: { headers: { authorization?: string }; user?: unknown } = {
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

  it('should allow request and attach decoded user for valid Bearer token', () => {
    const validToken = jwtService.sign({ sub: 'dev-partner' });
    const context = createMockContext(`Bearer ${validToken}`);

    const canActivate = guard.canActivate(context);
    expect(canActivate).toBe(true);

    const req = context.switchToHttp().getRequest();
    expect(req.user).toBeDefined();
    expect((req.user as { sub: string }).sub).toBe('dev-partner');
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
