import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { ApiKeyGuard } from './api-key.guard';

function contextWith(headers: Record<string, unknown>): ExecutionContext {
  return { switchToHttp: () => ({ getRequest: () => ({ headers }) }) } as unknown as ExecutionContext;
}

describe('ApiKeyGuard', () => {
  const saved = process.env.API_KEY;
  afterEach(() => {
    if (saved === undefined) delete process.env.API_KEY;
    else process.env.API_KEY = saved;
  });

  it('lets a request with the configured key through', () => {
    process.env.API_KEY = 'provider-key';
    expect(new ApiKeyGuard().canActivate(contextWith({ 'x-api-key': 'provider-key' }))).toBe(true);
  });

  it.each([
    ['a wrong key', { 'x-api-key': 'provider-kez' }],
    ['a longer key', { 'x-api-key': 'provider-key-and-more' }],
    ['no key', {}],
    ['a repeated header', { 'x-api-key': ['provider-key', 'provider-key'] }],
  ])('refuses %s', (_what, headers) => {
    process.env.API_KEY = 'provider-key';
    expect(() => new ApiKeyGuard().canActivate(contextWith(headers))).toThrow(UnauthorizedException);
  });

  it('refuses everything when no key is configured', () => {
    delete process.env.API_KEY;
    expect(() => new ApiKeyGuard().canActivate(contextWith({ 'x-api-key': '' }))).toThrow(UnauthorizedException);
  });
});
