import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { timingSafeEqual } from 'crypto';
import { Request } from 'express';

@Injectable()
export class ApiKeyGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const expected = process.env.API_KEY?.trim();
    if (!expected) {
      throw new UnauthorizedException('Invalid API key');
    }
    const req = context.switchToHttp().getRequest<Request>();
    const key = req.headers['x-api-key'];
    if (typeof key !== 'string' || !secretsEqual(key, expected)) {
      throw new UnauthorizedException('Invalid API key');
    }
    return true;
  }
}

function secretsEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}
