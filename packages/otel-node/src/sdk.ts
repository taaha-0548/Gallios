/**
 * Starts the OpenTelemetry Node SDK (traces + metrics over OTLP/HTTP).
 *
 * Must run before NestJS/express/http/pg/ioredis are required, so each app
 * imports a tiny `src/instrumentation.ts` as the very first line of main.ts.
 *
 * Configuration is standard OTel env:
 *   OTEL_EXPORTER_OTLP_ENDPOINT   e.g. http://otel-collector:4318 (unset → SDK off)
 *   OTEL_SDK_DISABLED=true        force off
 *   OTEL_SERVICE_NAME             overrides the name passed in code
 */
import { metrics } from '@opentelemetry/api';
import { getNodeAutoInstrumentations } from '@opentelemetry/auto-instrumentations-node';
import { OTLPMetricExporter } from '@opentelemetry/exporter-metrics-otlp-http';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { PeriodicExportingMetricReader } from '@opentelemetry/sdk-metrics';
import { NodeSDK } from '@opentelemetry/sdk-node';
import { ApplicationIdGenerator } from './application-trace.js';

let sdk: NodeSDK | undefined;

export interface StartOtelOptions {
  serviceName: string;
  /** URL paths whose inbound requests should not create spans. */
  ignorePaths?: string[];
}

export function otelEnabled(): boolean {
  if ((process.env.OTEL_SDK_DISABLED ?? '').toLowerCase() === 'true') return false;
  return Boolean(process.env.OTEL_EXPORTER_OTLP_ENDPOINT || process.env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT);
}

export function startOtel(opts: StartOtelOptions): boolean {
  if (sdk || !otelEnabled()) return false;
  const ignore = new Set(opts.ignorePaths ?? ['/health', '/v1/health', '/metrics']);

  sdk = new NodeSDK({
    serviceName: process.env.OTEL_SERVICE_NAME ?? opts.serviceName,
    resource: resourceFromAttributes({
      'service.namespace': 'gallio',
      'deployment.environment': process.env.DEPLOYMENT_ENV ?? 'local',
    }),
    idGenerator: new ApplicationIdGenerator(),
    traceExporter: new OTLPTraceExporter(),
    metricReader: new PeriodicExportingMetricReader({
      exporter: new OTLPMetricExporter(),
      exportIntervalMillis: Number(process.env.OTEL_METRIC_EXPORT_INTERVAL ?? 15000),
    }),
    instrumentations: [
      getNodeAutoInstrumentations({
        // Noisy and low value for this service mix.
        '@opentelemetry/instrumentation-fs': { enabled: false },
        '@opentelemetry/instrumentation-dns': { enabled: false },
        '@opentelemetry/instrumentation-net': { enabled: false },
        '@opentelemetry/instrumentation-http': {
          ignoreIncomingRequestHook: (req) => ignore.has((req.url ?? '').split('?')[0]),
        },
        // Never put SQL parameter values (customer ids, tokens) on spans.
        '@opentelemetry/instrumentation-pg': { enhancedDatabaseReporting: false },
        '@opentelemetry/instrumentation-ioredis': { dbStatementSerializer: (cmd) => cmd },
      }),
    ],
  });
  sdk.start();

  const shutdown = () => {
    sdk
      ?.shutdown()
      .catch(() => undefined)
      .finally(() => process.exit(0));
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
  return true;
}

/** Meter for app-level metrics (exported through the collector to Prometheus). */
export function getMeter(name = 'gallio.platform') {
  return metrics.getMeter(name);
}
