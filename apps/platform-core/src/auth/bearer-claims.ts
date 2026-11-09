import { UnauthorizedException } from '@nestjs/common';
import type { JwtService } from '@nestjs/jwt';

/** The verified claims of the request's Bearer token. Throws UNAUTHORIZED for a missing, malformed, bad or expired one. */
export function verifiedBearerClaims(jwt: JwtService, authorization: string | undefined): Record<string, unknown> {
  if (!authorization?.startsWith('Bearer ')) throw new UnauthorizedException();
  try {
    return jwt.verify(authorization.slice(7));
  } catch {
    throw new UnauthorizedException();
  }
}
