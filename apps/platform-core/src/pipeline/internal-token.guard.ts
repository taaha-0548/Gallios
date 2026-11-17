import {
  CanActivate,
  ExecutionContext,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { timingSafeEqual } from 'crypto';
import type { Request } from 'express';

export const INTERNAL_TOKEN_HEADER = 'x-internal-token';

export function pipelineInternalToken(): string | undefined {
  return process.env.PIPELINE_INTERNAL_TOKEN || undefined;
}

/**
 * Service-to-service auth for pipeline-crew → platform-core calls (SPEC 7).
 * A shared secret in a header; swap for mTLS or signed service tokens before
 * any non-local deployment.
 */
@Injectable()
export class InternalTokenGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const expected = pipelineInternalToken();
    if (!expected) {
      throw new ServiceUnavailableException({
        code: 'PIPELINE_NOT_CONFIGURED',
        message: 'PIPELINE_INTERNAL_TOKEN is not set',
      });
    }
    const req = context.switchToHttp().getRequest<Request>();
    const supplied = req.headers[INTERNAL_TOKEN_HEADER];
    if (typeof supplied !== 'string') {
      throw new UnauthorizedException({ code: 'UNAUTHORIZED', message: 'Missing internal token' });
    }
    const a = Buffer.from(supplied);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      throw new UnauthorizedException({ code: 'UNAUTHORIZED', message: 'Invalid internal token' });
    }
    return true;
  }
}
