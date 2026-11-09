import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import {
  FintechAccountsService,
  type FintechIdentity,
} from '../fintech-accounts/fintech-accounts.service';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly fintechAccounts: FintechAccountsService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest();
    const header = req.headers.authorization as string | undefined;
    if (!header?.startsWith('Bearer ')) {
      throw new UnauthorizedException();
    }
    let claims: Record<string, unknown>;
    try {
      claims = this.jwt.verify(header.slice(7));
    } catch {
      throw new UnauthorizedException();
    }
    if (typeof claims.fintechId !== 'string' || typeof claims.clientId !== 'string') {
      // Signed by us, but not for a fintech (for example, issued before fintech accounts existed).
      throw new UnauthorizedException();
    }
    await this.fintechAccounts.assertActive(claims.fintechId);
    req.user = claims;
    req.fintech = { id: claims.fintechId, clientId: claims.clientId } satisfies FintechIdentity;
    return true;
  }
}
