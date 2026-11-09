import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { DeveloperIdentity } from '../fintech-accounts/fintech-accounts.service';
import { DEVELOPER_SESSION_TYPE } from './token-types';

/** Guards developer calls. Only a developer session works here, never an access token. */
@Injectable()
export class DeveloperSessionGuard implements CanActivate {
  constructor(private readonly jwt: JwtService) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest();
    const header = req.headers.authorization as string | undefined;
    if (!header?.startsWith('Bearer ')) throw new UnauthorizedException();
    let claims: Record<string, unknown>;
    try {
      claims = this.jwt.verify(header.slice(7));
    } catch {
      throw new UnauthorizedException();
    }
    if (claims.typ !== DEVELOPER_SESSION_TYPE || typeof claims.sub !== 'string' || typeof claims.fintechId !== 'string') {
      throw new UnauthorizedException();
    }
    req.developer = { developerId: claims.sub, fintechId: claims.fintechId } satisfies DeveloperIdentity;
    return true;
  }
}
