import {
  CallHandler,
  ExecutionContext,
  Injectable,
  Logger,
  NestInterceptor,
} from '@nestjs/common';
import { Observable, throwError } from 'rxjs';
import { catchError, tap } from 'rxjs/operators';
import type { Request, Response } from 'express';
import { formatBodyForLog } from './format.js';
import { isHttpLogEnabled, shouldSkipHttpLogPath } from './config.js';

@Injectable()
export class HttpLoggingInterceptor implements NestInterceptor {
  private readonly logger = new Logger('HTTP');

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (!isHttpLogEnabled()) {
      return next.handle();
    }

    const http = context.switchToHttp();
    const req = http.getRequest<Request & { correlationId?: string }>();
    const res = http.getResponse<Response>();
    const path = req.originalUrl ?? req.url ?? '';
    if (shouldSkipHttpLogPath(path.split('?')[0] ?? path)) {
      return next.handle();
    }

    const method = req.method;
    const correlationId =
      req.correlationId ??
      (typeof req.headers['x-correlation-id'] === 'string'
        ? req.headers['x-correlation-id']
        : undefined);
    const started = Date.now();
    const service = process.env.HTTP_LOG_SERVICE_NAME ?? 'api';

    this.logger.log(
      `[${service} IN] ${method} ${path}` +
        (correlationId ? ` correlationId=${correlationId}` : '') +
        `\n  request: ${formatBodyForLog(req.body)}`,
    );

    return next.handle().pipe(
      tap((body) => {
        const ms = Date.now() - started;
        const status = res.statusCode;
        this.logger.log(
          `[${service} IN] ${method} ${path} → ${status} (${ms}ms)` +
            (correlationId ? ` correlationId=${correlationId}` : '') +
            `\n  response: ${formatBodyForLog(body)}`,
        );
      }),
      catchError((err: unknown) => {
        const ms = Date.now() - started;
        const message = err instanceof Error ? err.message : String(err);
        this.logger.error(
          `[${service} IN] ${method} ${path} → ERROR (${ms}ms)` +
            (correlationId ? ` correlationId=${correlationId}` : '') +
            `\n  error: ${message}`,
        );
        return throwError(() => err);
      }),
    );
  }
}
