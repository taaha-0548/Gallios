import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { DeveloperIdentity } from '../fintech-accounts/fintech-accounts.service';

/** The developer who made this request. Only meaningful on a route behind `DeveloperSessionGuard`. */
export const CurrentDeveloper = createParamDecorator((_data: unknown, context: ExecutionContext): DeveloperIdentity =>
  context.switchToHttp().getRequest().developer,
);
