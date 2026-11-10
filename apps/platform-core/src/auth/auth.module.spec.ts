import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Test } from '@nestjs/testing';
import { parse as parseYaml } from 'yaml';

// AuthModule refuses the JWT_SECRET that .env.example ships when NODE_ENV=production. So what lets platform-core boot
// depends on where it runs: the local Docker stack must not run as production, and Render must keep doing so.
const LOCAL_ONLY_SECRET = 'change-me-local-only';
const REFUSES_DEFAULT = 'Refusing to start in production with the default JWT_SECRET';
const REFUSES_EMPTY = 'JWT_SECRET is not set';
const REPO_ROOT = resolve(__dirname, '../../../..');

type Compose = {
  services: Record<string, { environment?: Record<string, unknown>; container_name?: string; ports?: unknown[] }>;
};
type RenderBlueprint = {
  services: Array<{ name: string; dockerfilePath: string; envVars?: Array<{ key: string; value?: unknown }> }>;
};

const savedEnv = { NODE_ENV: process.env.NODE_ENV, JWT_SECRET: process.env.JWT_SECRET };

afterEach(() => {
  setEnv('NODE_ENV', savedEnv.NODE_ENV);
  setEnv('JWT_SECRET', savedEnv.JWT_SECRET);
});

describe('AuthModule boot', () => {
  it('refuses to boot in production with the local-only default secret', async () => {
    await expect(bootAuthModule({ NODE_ENV: 'production', JWT_SECRET: LOCAL_ONLY_SECRET })).rejects.toThrow(
      REFUSES_DEFAULT,
    );
  });

  it('refuses to boot in production with an empty secret', async () => {
    await expect(bootAuthModule({ NODE_ENV: 'production', JWT_SECRET: '' })).rejects.toThrow(REFUSES_EMPTY);
  });

  it('refuses to boot in development with an empty secret', async () => {
    await expect(bootAuthModule({ NODE_ENV: 'development', JWT_SECRET: '' })).rejects.toThrow(REFUSES_EMPTY);
  });

  it('boots in production with a secret of its own', async () => {
    await expect(
      bootAuthModule({ NODE_ENV: 'production', JWT_SECRET: 'a-secret-generated-for-this-deploy' }),
    ).resolves.toBeUndefined();
  });

  it('boots in development with the local-only default secret', async () => {
    await expect(bootAuthModule({ NODE_ENV: 'development', JWT_SECRET: LOCAL_ONLY_SECRET })).resolves.toBeUndefined();
  });
});

describe('platform-core in the local Docker stack (cp .env.example .env, then pnpm stack:up)', () => {
  let compose: Compose;
  let environment: Record<string, string>;

  beforeAll(() => {
    compose = parseYaml(readText('infra/docker/docker-compose.yml'));
    environment = resolveEnvironment(compose.services['platform-core'].environment ?? {}, parseDotEnv('.env.example'));
  });

  it('boots with the JWT_SECRET that .env.example ships', async () => {
    await expect(
      bootAuthModule({ NODE_ENV: environment.NODE_ENV, JWT_SECRET: environment.JWT_SECRET }),
    ).resolves.toBeUndefined();
  });

  it('reaches the platform Postgres at its address on the Docker network, not the host-side address in .env', () => {
    const postgres = compose.services.postgres;
    const portInContainer = String(postgres.ports?.[0]).split(':').pop();

    expect({ host: environment.DB_HOST, port: environment.DB_PORT }).toEqual({
      host: postgres.container_name,
      port: portInContainer,
    });
  });
});

describe('platform-core as the Render blueprint deploys it', () => {
  let environment: Record<string, string>;

  beforeAll(() => {
    environment = renderEnvironment();
  });

  it.each([
    ['the default JWT_SECRET', LOCAL_ONLY_SECRET, REFUSES_DEFAULT],
    ['an empty JWT_SECRET', '', REFUSES_EMPTY],
  ])('refuses to boot with %s', async (_what, jwtSecret, message) => {
    await expect(bootAuthModule({ NODE_ENV: environment.NODE_ENV, JWT_SECRET: jwtSecret })).rejects.toThrow(message);
  });
});

function setEnv(key: string, value: string | undefined): void {
  if (value === undefined) delete process.env[key];
  else process.env[key] = value;
}

/** Loads AuthModule afresh under the given environment and compiles it, as platform-core does when it starts. */
async function bootAuthModule(env: { NODE_ENV: string | undefined; JWT_SECRET: string }): Promise<void> {
  setEnv('NODE_ENV', env.NODE_ENV);
  setEnv('JWT_SECRET', env.JWT_SECRET);
  let authModule: typeof import('./auth.module').AuthModule | undefined;
  jest.isolateModules(() => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- isolateModules needs a synchronous load
    authModule = (require('./auth.module') as typeof import('./auth.module')).AuthModule;
  });
  await Test.createTestingModule({ imports: [authModule!] }).compile();
}

function readText(pathFromRepoRoot: string): string {
  return readFileSync(join(REPO_ROOT, pathFromRepoRoot), 'utf8');
}

/** The KEY=VALUE lines of a dotenv file; `#` comments are dropped. */
function parseDotEnv(pathFromRepoRoot: string): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const line of readText(pathFromRepoRoot).split('\n')) {
    const entry = /^([A-Za-z_]\w*)=(.*)$/.exec(line.trim());
    if (entry) vars[entry[1]] = entry[2].replace(/\s+#.*$/, '').trim();
  }
  return vars;
}

/**
 * What `docker compose` hands the container: the service's environment, with each `${VAR:-default}` filled in from
 * `vars` (the .env file).
 */
function resolveEnvironment(
  environment: Record<string, unknown>,
  vars: Record<string, string>,
): Record<string, string> {
  const resolved: Record<string, string> = {};
  for (const [key, raw] of Object.entries(environment)) {
    const value = String(raw).replace(
      /\$\{(\w+)(?::-([^}]*))?\}/g,
      (_match, name: string, fallback = '') => vars[name] || fallback,
    );
    if (value.includes('${')) throw new Error(`${key}: interpolation this spec does not model: ${String(raw)}`);
    resolved[key] = value;
  }
  return resolved;
}

/** What Render gives platform-core: the ENV defaults of the image it builds, then the blueprint's own values. */
function renderEnvironment(): Record<string, string> {
  const blueprint: RenderBlueprint = parseYaml(readText('render.yaml'));
  const service = blueprint.services.find((candidate) => candidate.name === 'gallios-platform-core');
  if (!service) throw new Error('render.yaml has no gallios-platform-core service');

  const environment: Record<string, string> = {};
  for (const [, key, value] of readText(service.dockerfilePath).matchAll(/^ENV\s+(\w+)=(\S+)\s*$/gm)) {
    environment[key] = value;
  }
  for (const { key, value } of service.envVars ?? []) {
    if (typeof value === 'string') environment[key] = value;
  }
  return environment;
}
