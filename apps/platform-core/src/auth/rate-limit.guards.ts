import { ExecutionContext, Injectable } from '@nestjs/common';
import {
  ThrottlerGuard,
  type ThrottlerGenerateKeyFunction,
  type ThrottlerGetTrackerFunction,
  type ThrottlerOptions,
} from '@nestjs/throttler';
import { createHash } from 'node:crypto';

export const PER_FINTECH_RATE_LIMIT_KEY = 'gallio:rate-limit-per-fintech';

const FINTECH_THROTTLE_DEFAULT_LIMIT = 100;

/** FINTECH_THROTTLE_LIMIT, read per request; unset or not a positive number means the default of 100 a minute. */
function fintechLimit(): number {
  const configured = Number(process.env.FINTECH_THROTTLE_LIMIT);
  return Number.isFinite(configured) && configured > 0 ? configured : FINTECH_THROTTLE_DEFAULT_LIMIT;
}

/**
 * The global rate limit, per IP address. It leaves out the routes behind `@Protected()`, which are limited per fintech
 * by FintechRateLimitGuard instead. Sign-up, sign-in and the token call have no fintech yet, so they stay per IP.
 */
@Injectable()
export class IpRateLimitGuard extends ThrottlerGuard {
  protected async shouldSkip(context: ExecutionContext): Promise<boolean> {
    return !!this.reflector.getAllAndOverride<boolean>(PER_FINTECH_RATE_LIMIT_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
  }
}

/**
 * Limits product API calls per fintech (FINTECH_THROTTLE_LIMIT a minute, 100 by default), so one fintech cannot use up
 * another's allowance. One allowance covers all of a fintech's product calls. It runs after JwtAuthGuard, which names
 * the fintech on the request.
 */
@Injectable()
export class FintechRateLimitGuard extends ThrottlerGuard {
  protected async getTracker(req: { fintech: { id: string } }): Promise<string> {
    return req.fintech.id;
  }

  protected generateKey(_context: ExecutionContext, tracker: string, throttlerName: string): string {
    return createHash('md5').update(`fintech-${tracker}-${throttlerName}`).digest('hex');
  }

  protected async handleRequest(
    context: ExecutionContext,
    _limit: number,
    ttl: number,
    throttler: ThrottlerOptions,
    getTracker: ThrottlerGetTrackerFunction,
    generateKey: ThrottlerGenerateKeyFunction,
  ): Promise<boolean> {
    return super.handleRequest(context, fintechLimit(), ttl, throttler, getTracker, generateKey);
  }
}
