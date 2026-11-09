import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { FintechIdentity } from '../fintech-accounts/fintech-accounts.service';

/** The fintech that made this request. Only meaningful on a route behind `@Protected()`. */
export const CurrentFintech = createParamDecorator((_data: unknown, context: ExecutionContext): FintechIdentity =>
  context.switchToHttp().getRequest().fintech,
);
