// Must be the first import in main.ts (see apps/platform-core/src/instrumentation.ts).
import { startOtel } from '@gallio/otel';

startOtel({ serviceName: 'connector-stubs' });
