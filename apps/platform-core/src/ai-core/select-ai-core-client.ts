import { serviceUrl } from '../common/service-url';
import { HttpAiCoreClient } from './http-ai-core.client';
import type { AiCoreClientInterface } from './http-ai-core.client';
import { StubAiCoreClient } from './stub-ai-core.client';

/**
 * Picks the scoring client: ai-core unless the stub is switched on (AI_CORE_STUB_MODE=golden, for tests) or ai-core
 * has no address. The stub returns hardcoded scores that look real, so choosing it always logs a warning.
 */
export function selectAiCoreClient(
  env: Record<string, string | undefined>,
  logger: { warn(message: string): void },
): AiCoreClientInterface {
  if (env.AI_CORE_STUB_MODE === 'golden') {
    logger.warn(
      'AI_CORE_STUB_MODE=golden: scores are HARDCODED stub values, not from ai-core. Use only for tests.',
    );
    return new StubAiCoreClient();
  }
  if (!serviceUrl(env, 'AI_CORE_URL', 'AI_CORE_HOSTPORT')) {
    logger.warn(
      'Neither AI_CORE_URL nor AI_CORE_HOSTPORT is set, so scores are HARDCODED stub values, not from ai-core.',
    );
    return new StubAiCoreClient();
  }
  return new HttpAiCoreClient();
}
