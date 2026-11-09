import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { UseCaseKey } from '@gallio/connector-contracts';
import { FintechAccountsService } from '../fintech-accounts/fintech-accounts.service';

export const PRODUCT_METADATA_KEY = 'gallio:product';

/**
 * Refuses a call for a product the fintech does not subscribe to (PRODUCT_NOT_SUBSCRIBED). It runs after JwtAuthGuard,
 * which names the fintech, and before the handler, so no institution's data is read for a refused call.
 */
@Injectable()
export class ProductSubscriptionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly fintechAccounts: FintechAccountsService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const product = this.reflector.get<UseCaseKey | undefined>(PRODUCT_METADATA_KEY, context.getHandler());
    if (!product) return true;
    const { fintech } = context.switchToHttp().getRequest();
    await this.fintechAccounts.assertSubscribed(fintech.id, product);
    return true;
  }
}
