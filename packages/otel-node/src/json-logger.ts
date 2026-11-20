/**
 * NestJS LoggerService that writes one JSON object per line (SPEC 5.2):
 * `ts, level, service, context, msg, trace_id, span_id`. Loki parses these
 * fields and Grafana links `trace_id` to Tempo.
 *
 * Enable with LOG_FORMAT=json (the Docker stack does); otherwise Nest's
 * default pretty console logger is kept for local development.
 */
import type { LoggerService } from '@nestjs/common';
import { trace } from '@opentelemetry/api';

type Level = 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'verbose';

const ORDER: Record<Level, number> = { fatal: 0, error: 1, warn: 2, info: 3, debug: 4, verbose: 5 };

export class JsonLogger implements LoggerService {
  private readonly threshold: number;

  constructor(
    private readonly service: string,
    level: string = process.env.LOG_LEVEL ?? 'info',
  ) {
    this.threshold = ORDER[(level.toLowerCase() as Level)] ?? ORDER.info;
  }

  log(message: unknown, ...optional: unknown[]): void {
    this.write('info', message, optional);
  }
  error(message: unknown, ...optional: unknown[]): void {
    this.write('error', message, optional);
  }
  warn(message: unknown, ...optional: unknown[]): void {
    this.write('warn', message, optional);
  }
  debug(message: unknown, ...optional: unknown[]): void {
    this.write('debug', message, optional);
  }
  verbose(message: unknown, ...optional: unknown[]): void {
    this.write('verbose', message, optional);
  }
  fatal(message: unknown, ...optional: unknown[]): void {
    this.write('fatal', message, optional);
  }

  private write(level: Level, message: unknown, optional: unknown[]): void {
    if (ORDER[level] > this.threshold) return;
    // Nest passes (message, context) or, for errors, (message, stack, context).
    const args = [...optional];
    const context = typeof args[args.length - 1] === 'string' ? (args.pop() as string) : undefined;
    const stack = level === 'error' && typeof args[0] === 'string' ? (args.shift() as string) : undefined;

    const line: Record<string, unknown> = {
      ts: new Date().toISOString(),
      level,
      service: this.service,
      context,
      msg: message instanceof Error ? message.message : typeof message === 'string' ? message : safeJson(message),
    };
    const span = trace.getActiveSpan()?.spanContext();
    if (span && trace.isSpanContextValid(span)) {
      line.trace_id = span.traceId;
      line.span_id = span.spanId;
    }
    if (message instanceof Error) line.error_type = message.name;
    if (stack) line.stack = stack.split('\n').slice(0, 6).join('\n');
    process.stdout.write(`${JSON.stringify(line)}\n`);
  }
}

function safeJson(value: unknown): string {
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

export function useJsonLogs(): boolean {
  return (process.env.LOG_FORMAT ?? '').toLowerCase() === 'json';
}
