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
import { ACCESS_TOKEN_TYPE } from './token-types';

/**
 * Guards the product API. The token must be an access token (not a developer session) for a fintech, and issued under
 * the fintech's current credentials version, so a rotation cuts off every earlier token.
 */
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
    if (
      claims.typ !== ACCESS_TOKEN_TYPE ||
      typeof claims.fintechId !== 'string' ||
      typeof claims.clientId !== 'string' ||
      typeof claims.credentialsVersion !== 'number'
    ) {
      // Signed by us, but not an access token for a fintech (a developer session, or issued before fintech accounts).
      throw new UnauthorizedException();
    }
    if (!(await this.fintechAccounts.isCredentialsCurrent(claims.fintechId, claims.credentialsVersion))) {
      throw new UnauthorizedException();
    }
    req.user = claims;
    req.fintech = { id: claims.fintechId, clientId: claims.clientId } satisfies FintechIdentity;
    return true;
  }
}
