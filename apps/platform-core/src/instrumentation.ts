// Must be the first import in main.ts: OpenTelemetry has to patch http,
// express, pg and ioredis before NestJS requires them. No-op unless
// OTEL_EXPORTER_OTLP_ENDPOINT is set.
import { startOtel } from '@gallio/otel';

startOtel({ serviceName: 'platform-core' });
