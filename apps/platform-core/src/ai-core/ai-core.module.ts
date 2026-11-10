import { Logger, Module, Provider } from '@nestjs/common';
import { StubAiCoreClient } from './stub-ai-core.client';
import { HttpAiCoreClient } from './http-ai-core.client';
import { selectAiCoreClient } from './select-ai-core-client';

export const AI_CORE_CLIENT = 'AI_CORE_CLIENT';

const clientProvider: Provider = {
  provide: AI_CORE_CLIENT,
  useFactory: () => selectAiCoreClient(process.env, new Logger('AiCoreModule')),
};

@Module({
  providers: [clientProvider, StubAiCoreClient, HttpAiCoreClient],
  exports: [AI_CORE_CLIENT, StubAiCoreClient, HttpAiCoreClient],
})
export class AiCoreModule {}
