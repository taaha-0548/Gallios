import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { timingSafeEqual } from 'crypto';
import type { Request } from 'express';

@Injectable()
export class BankCallbackSecretGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const expected =
      process.env.CONSENT_CALLBACK_SECRET?.trim() ||
      'change-me-consent-callback-local-only';
    const req = context.switchToHttp().getRequest<Request>();
    const provided = req.headers['x-bank-callback-secret'];
    if (typeof provided !== 'string' || !secretsEqual(provided, expected)) {
      throw new UnauthorizedException('Invalid callback secret');
    }
    return true;
  }
}

function secretsEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ba.length !== bb.length) return false;
  return timingSafeEqual(ba, bb);
}
