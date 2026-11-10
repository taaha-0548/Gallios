/**
 * E2E: fintech accounts (#23). Access tokens come from a fintech's own credentials, held in the platform database.
 *
 * Covers, over HTTP against a real Postgres, with the scoring pipeline replaced by a stub:
 *  - the demo fintech is seeded with the well-known credentials locally
 *  - hosted environments (NODE_ENV=production) take the demo fintech's credentials from config, and never seed the
 *    well-known ones
 *  - the shared-client settings (AUTH_CLIENT_ID / AUTH_CLIENT_SECRET) no longer do anything
 *  - an access token must name a fintech
 */

import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter';
import { DeveloperEntity } from '../src/fintech-accounts/developer.entity';
import { FintechEntity } from '../src/fintech-accounts/fintech.entity';
import { ScoringOrchestratorService } from '../src/scoring/scoring-orchestrator.service';

const WELL_KNOWN = { clientId: 'dev-partner', clientSecret: 'dev-secret-change-me' };
const SCORING_BODY = {
  customerId: '42101-1234567-1',
  dataHolderConnections: [
    { domain: 'banking', institutionId: 'hbl' },
    { domain: 'wallet', institutionId: 'jazzcash' },
  ],
  consents: [{ consentId: '00000000-0000-4000-8000-000000000001', institutionId: 'hbl' }],
};

const ENV_KEYS = ['NODE_ENV', 'DEMO_FINTECH_CLIENT_ID', 'DEMO_FINTECH_CLIENT_SECRET', 'AUTH_CLIENT_ID', 'AUTH_CLIENT_SECRET'];
const savedEnv = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));
let app: INestApplication | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
});

/** Starts platform-core as main.ts does, with the scoring pipeline stubbed. */
async function startApp(env: Record<string, string | undefined>): Promise<INestApplication> {
  for (const [key, value] of Object.entries(env)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(ScoringOrchestratorService)
    .useValue({ execute: jest.fn().mockResolvedValue({ riskAssessment: { riskBand: 'LOW' } }) })
    .compile();
  app = moduleRef.createNestApplication();
  app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true }));
  app.useGlobalFilters(new AllExceptionsFilter());
  await app.init();
  return app;
}

/** Test setup: other suites leave the well-known demo fintech in the shared database, so start from none. */
async function removeAllFintechs(): Promise<void> {
  const dataSource = new DataSource({
    type: 'postgres',
    host: process.env.DB_HOST ?? 'localhost',
    port: Number(process.env.DB_PORT ?? '5432'),
    username: process.env.DB_USER ?? 'postgres',
    password: process.env.DB_PASSWORD ?? 'postgres',
    database: process.env.DB_NAME ?? 'platform_core_db',
    entities: [FintechEntity, DeveloperEntity],
    synchronize: true,
  });
  await dataSource.initialize();
  await dataSource.query('TRUNCATE TABLE "developer", "fintech" CASCADE'); // developers reference fintechs
  await dataSource.destroy();
}

function token(server: INestApplication, credentials: { clientId?: string; clientSecret?: string }) {
  return request(server.getHttpServer()).post('/v1/auth/token').send(credentials);
}

describe('Fintech accounts: local environment', () => {
  it('seeds the demo fintech with the well-known credentials', async () => {
    const server = await startApp({ NODE_ENV: 'test', DEMO_FINTECH_CLIENT_ID: undefined, DEMO_FINTECH_CLIENT_SECRET: undefined });

    const res = await token(server, WELL_KNOWN).expect(201);

    expect(res.body).toEqual({ accessToken: expect.any(String), expiresIn: 3600 });
  });

  it('refuses a known client ID with the wrong secret, and an unknown client ID', async () => {
    const server = await startApp({ NODE_ENV: 'test' });

    const wrongSecret = await token(server, { clientId: 'dev-partner', clientSecret: 'wrong-secret' }).expect(401);
    const unknownClient = await token(server, { clientId: 'someone-else', clientSecret: WELL_KNOWN.clientSecret }).expect(401);

    expect(wrongSecret.body.error.code).toBe('UNAUTHORIZED');
    expect(unknownClient.body.error.code).toBe('UNAUTHORIZED');
  });

  it('ignores the old shared-client settings', async () => {
    const server = await startApp({ NODE_ENV: 'test', AUTH_CLIENT_ID: 'old-shared', AUTH_CLIENT_SECRET: 'old-shared-secret' });

    await token(server, { clientId: 'old-shared', clientSecret: 'old-shared-secret' }).expect(401);
    await token(server, WELL_KNOWN).expect(201);
  });

  it('accepts an access token that names a fintech on a product call', async () => {
    const server = await startApp({ NODE_ENV: 'test' });
    const { accessToken } = (await token(server, WELL_KNOWN).expect(201)).body;

    await request(server.getHttpServer())
      .post('/v1/scoring/bnpl')
      .set('Authorization', `Bearer ${accessToken}`)
      .send(SCORING_BODY)
      .expect(201);
  });

  it('refuses a validly signed access token that names no fintech, such as one from the old shared client', async () => {
    const server = await startApp({ NODE_ENV: 'test' });
    const oldStyleToken = server.get(JwtService).sign({ sub: 'dev-partner' });

    const res = await request(server.getHttpServer())
      .post('/v1/scoring/bnpl')
      .set('Authorization', `Bearer ${oldStyleToken}`)
      .send(SCORING_BODY)
      .expect(401);

    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });
});

describe('Fintech accounts: hosted environment (NODE_ENV=production)', () => {
  beforeEach(removeAllFintechs);

  it('takes the demo fintech credentials from config, and refuses the well-known ones', async () => {
    const server = await startApp({
      NODE_ENV: 'production',
      DEMO_FINTECH_CLIENT_ID: 'demo-hosted',
      DEMO_FINTECH_CLIENT_SECRET: 'a-secret-chosen-for-this-deploy',
    });

    await token(server, { clientId: 'demo-hosted', clientSecret: 'a-secret-chosen-for-this-deploy' }).expect(201);
    await token(server, WELL_KNOWN).expect(401);
  });

  it('seeds nobody when no demo credentials are configured', async () => {
    const server = await startApp({
      NODE_ENV: 'production',
      DEMO_FINTECH_CLIENT_ID: undefined,
      DEMO_FINTECH_CLIENT_SECRET: undefined,
    });

    await token(server, WELL_KNOWN).expect(401);
  });

  it('never seeds the well-known secret, even when config sets it', async () => {
    const server = await startApp({
      NODE_ENV: 'production',
      DEMO_FINTECH_CLIENT_ID: 'dev-partner',
      DEMO_FINTECH_CLIENT_SECRET: 'dev-secret-change-me',
    });

    await token(server, WELL_KNOWN).expect(401);
  });
});
