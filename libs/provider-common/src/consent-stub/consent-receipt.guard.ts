import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import type { Request } from 'express';
import {
  ReceiptVerifyError,
  resolveReceiptSecret,
  verifyReceiptJwt,
} from './verify-receipt-jwt.js';

/**
 * Banking export requires x-consent-receipt (AccessReceipt JWT).
 * No-ops for non-bank providers that share ExportController.
 *
 * Verifies HMAC + exp only (KL-CONSENT-001: revoke is not visible here).
 */
@Injectable()
export class ConsentReceiptGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    if (process.env.PROVIDER_DOMAIN !== 'commercial_bank') {
      return true;
    }
    const req = context.switchToHttp().getRequest<Request>();
    const token = req.headers['x-consent-receipt'];
    if (typeof token !== 'string' || !token.trim()) {
      throw new ForbiddenException({
        denialReason: 'consent_missing',
        message: 'Banking export requires x-consent-receipt',
      });
    }
    try {
      const claims = verifyReceiptJwt(token, resolveReceiptSecret());
      if (claims.domain !== 'banking') {
        throw new ForbiddenException({
          denialReason: 'consent_missing',
          message: 'Receipt domain is not banking',
        });
      }
      return true;
    } catch (err: unknown) {
      if (err instanceof ForbiddenException) throw err;
      const reason =
        err instanceof ReceiptVerifyError ? err.reason : 'consent_missing';
      throw new ForbiddenException({
        denialReason: reason,
        message: 'Invalid or expired consent receipt',
      });
    }
  }
}
