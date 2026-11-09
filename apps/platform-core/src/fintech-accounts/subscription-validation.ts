import { BadRequestException } from '@nestjs/common';
import { getUseCaseKeys } from '@gallio/use-case-config';

/**
 * Checks a subscription change by hand, like parseSignUp, so a failure carries the stable VALIDATION_FAILED code and
 * names the field. The valid products are the keys of the shared product config, so a new product there can be
 * subscribed to without a code change. A product listed twice counts once, and the order given is kept.
 */
export function parseSubscriptions(body: unknown): string[] {
  const raw = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>;
  const valid: string[] = getUseCaseKeys();
  const products = raw.products;

  if (!Array.isArray(products)) {
    throw invalid('products must be an array of product keys (it may be empty)');
  }
  const unknown = products.filter((product) => typeof product !== 'string' || !valid.includes(product));
  if (unknown.length > 0) {
    throw invalid(`products must each be one of: ${valid.join(', ')}`);
  }
  return [...new Set(products as string[])];
}

function invalid(message: string): BadRequestException {
  return new BadRequestException({ code: 'VALIDATION_FAILED', message: [message] });
}
