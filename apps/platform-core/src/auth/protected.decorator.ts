import { SetMetadata, UseGuards, applyDecorators } from '@nestjs/common';
import type { UseCaseKey } from '@gallio/connector-contracts';
import { JwtAuthGuard } from './jwt-auth.guard';
import { PRODUCT_METADATA_KEY, ProductSubscriptionGuard } from './product-subscription.guard';

/** Requires an access token. Give a product to also require that the fintech subscribes to it. */
export function Protected(product?: UseCaseKey) {
  return applyDecorators(
    SetMetadata(PRODUCT_METADATA_KEY, product),
    UseGuards(JwtAuthGuard, ProductSubscriptionGuard),
  );
}
