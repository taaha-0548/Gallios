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
import { verifiedBearerClaims } from './bearer-claims';
import { ACCESS_TOKEN_TYPE } from './token-types';

/**
 * Guards the product API. The token must be an access token (not a developer session) for a fintech, and issued under
 * the fintech's current credentials version, so a rotation cuts off every earlier token. A disabled fintech is refused
 * with FINTECH_DISABLED on every call, and its tokens work again once it is re-enabled.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly fintechAccounts: FintechAccountsService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest();
    const claims = verifiedBearerClaims(this.jwt, req.headers.authorization);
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
    await this.fintechAccounts.assertActive(claims.fintechId);
    req.user = claims;
    req.fintech = { id: claims.fintechId, clientId: claims.clientId } satisfies FintechIdentity;
    return true;
  }
}
