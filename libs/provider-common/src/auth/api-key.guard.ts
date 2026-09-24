import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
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
    if (typeof key !== 'string' || key !== expected) {
      throw new UnauthorizedException('Invalid API key');
    }
    return true;
  }
}
