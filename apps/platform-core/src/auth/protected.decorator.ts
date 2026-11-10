import { SetMetadata, UseGuards, applyDecorators } from '@nestjs/common';
import type { UseCaseKey } from '@gallio/connector-contracts';
import { JwtAuthGuard } from './jwt-auth.guard';
import { PRODUCT_METADATA_KEY, ProductSubscriptionGuard } from './product-subscription.guard';
import { FintechRateLimitGuard, PER_FINTECH_RATE_LIMIT_KEY } from './rate-limit.guards';

/**
 * Requires an access token. Give a product to also require that the fintech subscribes to it. The call is rate-limited
 * per fintech rather than per IP address.
 */
export function Protected(product?: UseCaseKey) {
  return applyDecorators(
    SetMetadata(PRODUCT_METADATA_KEY, product),
    SetMetadata(PER_FINTECH_RATE_LIMIT_KEY, true),
    UseGuards(JwtAuthGuard, FintechRateLimitGuard, ProductSubscriptionGuard),
  );
}
