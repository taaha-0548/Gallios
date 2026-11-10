import { selectAiCoreClient } from './select-ai-core-client';
import { HttpAiCoreClient } from './http-ai-core.client';
import { StubAiCoreClient } from './stub-ai-core.client';

describe('selectAiCoreClient', () => {
  const warn = jest.fn();
  const logger = { warn };

  beforeEach(() => warn.mockClear());

  it('calls ai-core when nothing about the stub is configured', () => {
    const client = selectAiCoreClient({ AI_CORE_URL: 'http://ai-core:8000' }, logger);
    expect(client).toBeInstanceOf(HttpAiCoreClient);
    expect(warn).not.toHaveBeenCalled();
  });

  it('uses the stub and warns loudly when stub mode is switched on', () => {
    const client = selectAiCoreClient(
      { AI_CORE_STUB_MODE: 'golden', AI_CORE_URL: 'http://ai-core:8000' },
      logger,
    );
    expect(client).toBeInstanceOf(StubAiCoreClient);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toMatch(/hardcoded/i);
  });

  it('falls back to the stub with a warning when ai-core has no address', () => {
    const client = selectAiCoreClient({}, logger);
    expect(client).toBeInstanceOf(StubAiCoreClient);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toMatch(/AI_CORE_URL/);
  });
});
