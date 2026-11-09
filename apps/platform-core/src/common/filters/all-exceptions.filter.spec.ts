import { ArgumentsHost, BadRequestException, HttpException, HttpStatus } from '@nestjs/common';
import { AllExceptionsFilter } from './all-exceptions.filter';

describe('AllExceptionsFilter', () => {
  let filter: AllExceptionsFilter;

  beforeEach(() => {
    filter = new AllExceptionsFilter();
  });

  function createMockHost(correlationIdHeader?: string) {
    const jsonMock = jest.fn();
    const statusMock = jest.fn().mockReturnValue({ json: jsonMock });

    const req = {
      url: '/v1/scoring/bnpl',
      headers: {
        'x-correlation-id': correlationIdHeader,
      },
    };
    const res = {
      status: statusMock,
    };

    const host = {
      switchToHttp: () => ({
        getRequest: () => req,
        getResponse: () => res,
      }),
    } as unknown as ArgumentsHost;

    return { host, statusMock, jsonMock };
  }

  it('should format HttpException into standardized error JSON', () => {
    const { host, statusMock, jsonMock } = createMockHost('test-correlation-123');
    const exception = new BadRequestException('Invalid connection domain');

    filter.catch(exception, host);

    expect(statusMock).toHaveBeenCalledWith(HttpStatus.BAD_REQUEST);
    expect(jsonMock).toHaveBeenCalledWith(
      expect.objectContaining({
        error: expect.objectContaining({
          code: 'BAD_REQUEST',
          message: 'Invalid connection domain',
          statusCode: 400,
          correlationId: 'test-correlation-123',
          path: '/v1/scoring/bnpl',
        }),
      }),
    );
  });

  it('gives a bare-string HttpException, such as the throttler 429, a code from its status', () => {
    const { host, statusMock, jsonMock } = createMockHost('test-correlation-123');

    filter.catch(new HttpException('ThrottlerException: Too Many Requests', HttpStatus.TOO_MANY_REQUESTS), host);

    expect(statusMock).toHaveBeenCalledWith(429);
    expect(jsonMock).toHaveBeenCalledWith(
      expect.objectContaining({ error: expect.objectContaining({ code: 'TOO_MANY_REQUESTS', statusCode: 429 }) }),
    );
  });

  it('should format unhandled Error into 500 without leaking internal message (production)', () => {
    const { host, statusMock, jsonMock } = createMockHost('test-correlation-456');
    const exception = new Error('Database connection failed');

    // The test environment runs with NODE_ENV=production, so internal error
    // messages must NOT leak to the client.
    const prev = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    filter.catch(exception, host);
    if (prev === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prev;

    expect(statusMock).toHaveBeenCalledWith(HttpStatus.INTERNAL_SERVER_ERROR);
    expect(jsonMock).toHaveBeenCalledWith(
      expect.objectContaining({
        error: expect.objectContaining({
          code: 'INTERNAL_SERVER_ERROR',
          message: 'Internal server error',
          statusCode: 500,
          correlationId: 'test-correlation-456',
        }),
      }),
    );
  });

  it('should expose error message outside production for debugging', () => {
    const { host, statusMock, jsonMock } = createMockHost('test-correlation-789');
    const exception = new Error('Database connection failed');

    const prev = process.env.NODE_ENV;
    process.env.NODE_ENV = 'development';
    filter.catch(exception, host);
    if (prev === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prev;

    expect(statusMock).toHaveBeenCalledWith(HttpStatus.INTERNAL_SERVER_ERROR);
    expect(jsonMock).toHaveBeenCalledWith(
      expect.objectContaining({
        error: expect.objectContaining({
          message: 'Database connection failed',
        }),
      }),
    );
  });
});
