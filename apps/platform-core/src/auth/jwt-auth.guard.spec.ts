import { ExecutionContext, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { FintechAccountsService } from '../fintech-accounts/fintech-accounts.service';
import { JwtAuthGuard } from './jwt-auth.guard';

describe('JwtAuthGuard', () => {
  let guard: JwtAuthGuard;
  let jwtService: JwtService;
  let isCredentialsCurrent: jest.Mock;
  let assertActive: jest.Mock;
  const accessClaims = { typ: 'access', sub: 'fintech-1', fintechId: 'fintech-1', clientId: 'dev-partner', credentialsVersion: 1 };

  beforeEach(() => {
    jwtService = new JwtService({ secret: 'test-secret' });
    isCredentialsCurrent = jest.fn().mockResolvedValue(true);
    assertActive = jest.fn().mockResolvedValue(undefined);
    guard = new JwtAuthGuard(jwtService, {
      isCredentialsCurrent,
      assertActive,
    } as unknown as FintechAccountsService);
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

  it('should allow the request and attach the calling fintech for a valid Bearer token', async () => {
    const validToken = jwtService.sign(accessClaims);
    const context = createMockContext(`Bearer ${validToken}`);

    const canActivate = await guard.canActivate(context);
    expect(canActivate).toBe(true);
    expect(isCredentialsCurrent).toHaveBeenCalledWith('fintech-1', 1);
    expect(assertActive).toHaveBeenCalledWith('fintech-1');

    const req = context.switchToHttp().getRequest();
    expect(req.fintech).toEqual({ id: 'fintech-1', clientId: 'dev-partner' });
  });

  it('should throw UnauthorizedException for a signed token that names no fintech', async () => {
    const context = createMockContext(`Bearer ${jwtService.sign({ sub: 'dev-partner' })}`);
    await expect(guard.canActivate(context)).rejects.toThrow(UnauthorizedException);
  });

  it('should throw UnauthorizedException for a developer session', async () => {
    const session = jwtService.sign({ ...accessClaims, typ: 'developer' });
    await expect(guard.canActivate(createMockContext(`Bearer ${session}`))).rejects.toThrow(UnauthorizedException);
  });

  it('should throw UnauthorizedException for a token with no credentials version', async () => {
    const claims: Partial<typeof accessClaims> = { ...accessClaims };
    delete claims.credentialsVersion;
    await expect(guard.canActivate(createMockContext(`Bearer ${jwtService.sign(claims)}`))).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('should throw UnauthorizedException for a token issued before the last rotation', async () => {
    isCredentialsCurrent.mockResolvedValue(false);
    await expect(guard.canActivate(createMockContext(`Bearer ${jwtService.sign(accessClaims)}`))).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('should not answer UNAUTHORIZED when the credentials check itself fails', async () => {
    isCredentialsCurrent.mockRejectedValue(new Error('database down'));
    await expect(guard.canActivate(createMockContext(`Bearer ${jwtService.sign(accessClaims)}`))).rejects.toThrow(
      'database down',
    );
  });

  it('should throw UnauthorizedException when authorization header is missing', async () => {
    const context = createMockContext(undefined);
    await expect(guard.canActivate(context)).rejects.toThrow(UnauthorizedException);
  });

  it('should throw UnauthorizedException when token does not start with Bearer', async () => {
    const context = createMockContext('Basic dXNlcjpwYXNz');
    await expect(guard.canActivate(context)).rejects.toThrow(UnauthorizedException);
  });

  it('should throw UnauthorizedException when token is invalid or expired', async () => {
    const context = createMockContext('Bearer invalid-jwt-token');
    await expect(guard.canActivate(context)).rejects.toThrow(UnauthorizedException);
  });

  it('should pass on the refusal when the fintech is disabled, and not attach it to the request', async () => {
    assertActive.mockRejectedValue(new ForbiddenException());
    const context = createMockContext(`Bearer ${jwtService.sign(accessClaims)}`);

    await expect(guard.canActivate(context)).rejects.toThrow(ForbiddenException);
    expect(context.switchToHttp().getRequest().fintech).toBeUndefined();
  });
});
