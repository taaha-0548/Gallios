import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { FintechIdentity } from '../fintech-accounts/fintech-accounts.service';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(private readonly jwt: JwtService) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest();
    const header = req.headers.authorization as string | undefined;
    if (!header?.startsWith('Bearer ')) {
      throw new UnauthorizedException();
    }
    try {
      const claims = this.jwt.verify(header.slice(7));
      if (typeof claims.fintechId !== 'string' || typeof claims.clientId !== 'string') {
        // Signed by us, but not for a fintech (for example, issued before fintech accounts existed).
        throw new UnauthorizedException();
      }
      req.user = claims;
      req.fintech = { id: claims.fintechId, clientId: claims.clientId } satisfies FintechIdentity;
      return true;
    } catch {
      throw new UnauthorizedException();
    }
  }
}
