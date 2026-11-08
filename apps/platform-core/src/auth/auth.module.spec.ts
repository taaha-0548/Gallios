import { Test } from '@nestjs/testing';

// AuthModule resolves the secret that signs access tokens while platform-core boots.
const LOCAL_ONLY_SECRET = 'change-me-local-only';

describe('AuthModule boot', () => {
  const saved = { NODE_ENV: process.env.NODE_ENV, JWT_SECRET: process.env.JWT_SECRET };

  afterEach(() => {
    restoreEnv('NODE_ENV', saved.NODE_ENV);
    restoreEnv('JWT_SECRET', saved.JWT_SECRET);
  });

  it('refuses to boot in production with the local-only default secret', async () => {
    await expect(bootAuthModule({ NODE_ENV: 'production', JWT_SECRET: LOCAL_ONLY_SECRET })).rejects.toThrow(
      'Refusing to start in production with the default JWT_SECRET',
    );
  });

  it('refuses to boot in production with an empty secret', async () => {
    await expect(bootAuthModule({ NODE_ENV: 'production', JWT_SECRET: '' })).rejects.toThrow(
      'JWT_SECRET is not set',
    );
  });

  it('boots in production with a secret of its own', async () => {
    await expect(
      bootAuthModule({ NODE_ENV: 'production', JWT_SECRET: 'a-secret-generated-for-this-deploy' }),
    ).resolves.toBeUndefined();
  });

  it('boots in development with the local-only default secret, as the local Docker stack runs it', async () => {
    await expect(bootAuthModule({ NODE_ENV: 'development', JWT_SECRET: LOCAL_ONLY_SECRET })).resolves.toBeUndefined();
  });
});

function restoreEnv(key: string, value: string | undefined): void {
  if (value === undefined) delete process.env[key];
  else process.env[key] = value;
}

/** Loads AuthModule afresh under the given environment and compiles it, as platform-core does when it starts. */
async function bootAuthModule(env: { NODE_ENV: string; JWT_SECRET: string }): Promise<void> {
  process.env.NODE_ENV = env.NODE_ENV;
  process.env.JWT_SECRET = env.JWT_SECRET;
  let authModule: typeof import('./auth.module').AuthModule | undefined;
  jest.isolateModules(() => {
    authModule = (require('./auth.module') as typeof import('./auth.module')).AuthModule;
  });
  await Test.createTestingModule({ imports: [authModule!] }).compile();
}
