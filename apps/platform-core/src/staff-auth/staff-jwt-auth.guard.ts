import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';
import { StaffAuthService, StaffIdentity } from './staff-auth.service';

@Injectable()
export class StaffJwtAuthGuard implements CanActivate {
  constructor(private readonly staffAuth: StaffAuthService) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request & { staffUser?: StaffIdentity }>();
    const token = req.headers['x-staff-token'] as string | undefined;
    if (!token) {
      throw new UnauthorizedException({ code: 'STAFF_AUTH_REQUIRED', message: 'Missing x-staff-token header' });
    }
    try {
      req.staffUser = this.staffAuth.decode(token);
      return true;
    } catch {
      throw new UnauthorizedException({ code: 'STAFF_AUTH_REQUIRED', message: 'Invalid or expired staff token' });
    }
  }
}
