import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { timingSafeEqual } from 'crypto';
import type { Request } from 'express';
import { resolveCallbackSecret } from './consent.constants';

@Injectable()
export class BankCallbackGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const expected = resolveCallbackSecret();
    const req = context.switchToHttp().getRequest<Request>();
    const provided = req.headers['x-bank-callback-secret'];
    if (typeof provided !== 'string' || !secretsEqual(provided, expected)) {
      throw new UnauthorizedException({
        code: 'UNAUTHORIZED',
        message: 'Invalid bank callback secret',
      });
    }
    return true;
  }
}

function secretsEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ba.length !== bb.length) {
    return false;
  }
  return timingSafeEqual(ba, bb);
}
