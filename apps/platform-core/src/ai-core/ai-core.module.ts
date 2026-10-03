import { Module, Provider } from '@nestjs/common';
import { StubAiCoreClient } from './stub-ai-core.client';
import { HttpAiCoreClient } from './http-ai-core.client';
import { serviceUrl } from '../common/service-url';

export const AI_CORE_CLIENT = 'AI_CORE_CLIENT';

const clientProvider: Provider = {
  provide: AI_CORE_CLIENT,
  useFactory: () => {
    const stubMode = process.env.AI_CORE_STUB_MODE ?? 'golden';
    if (stubMode === 'golden' || !serviceUrl(process.env, 'AI_CORE_URL', 'AI_CORE_HOSTPORT')) {
      return new StubAiCoreClient();
    }
    return new HttpAiCoreClient();
  },
};

@Module({
  providers: [clientProvider, StubAiCoreClient, HttpAiCoreClient],
  exports: [AI_CORE_CLIENT, StubAiCoreClient, HttpAiCoreClient],
})
export class AiCoreModule {}
