/**
 * One trace per application (SPEC 5.2).
 *
 * When a client did not send a W3C `traceparent`, the scoring request starts a
 * fresh root span whose trace id IS the correlation id (UUID without dashes).
 * pipeline-crew, AI Core and Langfuse use the same convention, so the id a
 * partner / auditor holds opens the full distributed trace directly.
 * If the caller already sent a `traceparent`, we join the caller's trace.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import {
  context,
  SpanStatusCode,
  trace,
  type Attributes,
  type Link,
  type Span,
} from '@opentelemetry/api';
import { RandomIdGenerator, type IdGenerator } from '@opentelemetry/sdk-trace-base';

const forcedTraceId = new AsyncLocalStorage<string>();
const TRACER = 'gallio.platform';

export class ApplicationIdGenerator implements IdGenerator {
  private readonly random = new RandomIdGenerator();

  generateTraceId(): string {
    return forcedTraceId.getStore() ?? this.random.generateTraceId();
  }

  generateSpanId(): string {
    return this.random.generateSpanId();
  }
}

/** UUID → 32-char lowercase hex trace id, or null if it is not a usable id. */
export function traceIdFromApplicationId(applicationId: string): string | null {
  const hex = applicationId.replace(/-/g, '').toLowerCase();
  return /^[0-9a-f]{32}$/.test(hex) && !/^0+$/.test(hex) ? hex : null;
}

export function currentTraceId(): string | undefined {
  const ctx = trace.getActiveSpan()?.spanContext();
  return ctx && trace.isSpanContextValid(ctx) ? ctx.traceId : undefined;
}

export interface ApplicationSpanOptions {
  applicationId: string;
  /** True when the inbound request carried a `traceparent` header. */
  joinCallerTrace: boolean;
  attributes?: Attributes;
}

/**
 * Run `fn` inside the application's root span. Errors are recorded on the
 * span and re-thrown unchanged.
 */
export async function withApplicationSpan<T>(
  name: string,
  opts: ApplicationSpanOptions,
  fn: (span: Span) => Promise<T>,
): Promise<T> {
  const tracer = trace.getTracer(TRACER);
  const attributes: Attributes = {
    'gallio.application_id': opts.applicationId,
    ...opts.attributes,
  };

  const body = async (span: Span): Promise<T> => {
    try {
      return await fn(span);
    } catch (err) {
      span.recordException(err as Error);
      span.setStatus({ code: SpanStatusCode.ERROR, message: (err as Error)?.message });
      throw err;
    } finally {
      span.end();
    }
  };

  const forced = traceIdFromApplicationId(opts.applicationId);
  if (opts.joinCallerTrace || !forced) {
    return tracer.startActiveSpan(name, { attributes }, body);
  }

  const active = trace.getActiveSpan();
  const links: Link[] =
    active && trace.isSpanContextValid(active.spanContext())
      ? [{ context: active.spanContext() }]
      : [];
  return forcedTraceId.run(forced, () =>
    tracer.startActiveSpan(name, { root: true, links, attributes }, context.active(), body),
  );
}
