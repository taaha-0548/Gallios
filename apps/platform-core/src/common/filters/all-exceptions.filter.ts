import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    const correlationId =
      (request.headers['x-correlation-id'] as string) ??
      (request as Request & { correlationId?: string }).correlationId ??
      'unknown-correlation-id';

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message: string | string[] = 'Internal server error';
    let code = 'INTERNAL_SERVER_ERROR';

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const res = exception.getResponse();

      if (typeof res === 'string') {
        message = res;
        code = this.getStatusName(status); // e.g. the throttler's 429, whose response is a bare string
      } else if (typeof res === 'object' && res !== null) {
        const resObj = res as Record<string, unknown>;
        message = (resObj.message as string | string[]) ?? exception.message;
        if (typeof resObj.code === 'string') {
          code = resObj.code;
        } else if (typeof resObj.error === 'string') {
          code = resObj.error.toUpperCase().replace(/\s+/g, '_');
        } else {
          code = this.getStatusName(status);
        }
      } else {
        message = exception.message;
      }
    } else if (exception instanceof Error) {
      // Never leak internal error details (DB host, stack, driver messages) to
      // clients in production — log the full detail server-side, return a
      // generic 500.
      this.logger.error(
        `Unhandled Error on path ${request.url} [CorrelationId: ${correlationId}]: ${exception.stack}`,
      );
      if (process.env.NODE_ENV === 'production') {
        message = 'Internal server error';
      } else {
        message = exception.message;
      }
    }

    response.status(status).json({
      error: {
        code,
        message,
        statusCode: status,
        correlationId,
        timestamp: new Date().toISOString(),
        path: request.url,
      },
    });
  }

  private getStatusName(status: number): string {
    switch (status) {
      case 400:
        return 'BAD_REQUEST';
      case 401:
        return 'UNAUTHORIZED';
      case 403:
        return 'FORBIDDEN';
      case 404:
        return 'NOT_FOUND';
      case 429:
        return 'TOO_MANY_REQUESTS';
      case 504:
        return 'GATEWAY_TIMEOUT';
      default:
        return 'INTERNAL_SERVER_ERROR';
    }
  }
}
