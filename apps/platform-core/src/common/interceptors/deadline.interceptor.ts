import {
  Injectable,
  NestInterceptor,
  ExecutionContext,
  CallHandler,
  GatewayTimeoutException,
} from '@nestjs/common';
import { Observable, TimeoutError, throwError } from 'rxjs';
import { catchError, timeout } from 'rxjs/operators';
import { Request } from 'express';

@Injectable()
export class DeadlineInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = context.switchToHttp().getRequest<Request>();
    const path = req.path ?? '';
    
    const isHomeLoan = path.includes('home-loan');
    const defaultDeadline = Number(process.env.GATEWAY_DEADLINE_MS ?? 15000);
    const homeLoanDeadline = Number(
      process.env.GATEWAY_DEADLINE_HOME_LOAN_MS ?? 30000,
    );
    const deadlineMs = isHomeLoan ? homeLoanDeadline : defaultDeadline;

    return next.handle().pipe(
      timeout(deadlineMs),
      catchError((err) => {
        if (err instanceof TimeoutError) {
          return throwError(
            () =>
              new GatewayTimeoutException(
                `Gateway deadline of ${deadlineMs}ms exceeded for path ${path}`,
              ),
          );
        }
        return throwError(() => err);
      }),
    );
  }
}
