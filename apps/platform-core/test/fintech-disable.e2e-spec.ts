/**
 * E2E: the operator disables and re-enables a fintech (#27, OPS-4).
 *
 * The operator's script (src/fintech-accounts/fintech-admin.ts) runs as a child process against the test database,
 * and the API's behaviour is checked over HTTP, against a real Postgres, with the scoring pipeline stubbed.
 */

import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { JwtService } from '@nestjs/jwt';
import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter';
import { FintechEntity } from '../src/fintech-accounts/fintech.entity';
import { hashSecret } from '../src/fintech-accounts/secret-hash';
import { ScoringOrchestratorService } from '../src/scoring/scoring-orchestrator.service';

const DEMO = { clientId: 'dev-partner', clientSecret: 'dev-secret-change-me' };
const OTHER = { clientId: 'other-fintech', clientSecret: 'other-fintech-secret' };
const PASSWORD = 'a-long-enough-password';
const SCORING_BODY = {
  customerId: '42101-1234567-1',
  dataHolderConnections: [
    { domain: 'banking', institutionId: 'hbl' },
    { domain: 'wallet', institutionId: 'jazzcash' },
  ],
  consents: [{ consentId: '00000000-0000-4000-8000-000000000001', institutionId: 'hbl' }],
};

const PLATFORM_CORE_DIR = path.resolve(__dirname, '..');
let app: INestApplication;
let dataSource: DataSource;

function dbConfig() {
  return {
    host: process.env.DB_HOST ?? 'localhost',
    port: Number(process.env.DB_PORT ?? '5432'),
    username: process.env.DB_USER ?? 'postgres',
    password: process.env.DB_PASSWORD ?? 'postgres',
    database: process.env.DB_NAME ?? 'platform_core_db',
  };
}

/** Runs the operator's script the way an operator would, against the same database as the API. */
function operator(...args: string[]) {
  const result = spawnSync(
    process.execPath,
    ['-r', 'ts-node/register/transpile-only', '-r', 'tsconfig-paths/register', 'src/fintech-accounts/fintech-admin.ts', ...args],
    {
      cwd: PLATFORM_CORE_DIR,
      env: { ...process.env, DB_NAME: dbConfig().database },
      encoding: 'utf8',
    },
  );
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

function token(credentials: { clientId: string; clientSecret: string }) {
  return request(app.getHttpServer()).post('/v1/auth/token').send(credentials);
}

let counter = 0;

/** Signs a fintech up through the API, so it has a real developer row. */
async function signUp() {
  counter += 1;
  const body = { name: 'Acme Lending', email: `Dev-${Date.now()}-${counter}@Example.com`, password: PASSWORD };
  const res = await request(app.getHttpServer()).post('/v1/fintechs').send(body).expect(201);
  return { email: body.email, password: body.password, clientId: res.body.clientId, clientSecret: res.body.clientSecret };
}

function score(accessToken: string) {
  return request(app.getHttpServer())
    .post('/v1/scoring/bnpl')
    .set('Authorization', `Bearer ${accessToken}`)
    .send(SCORING_BODY);
}

beforeAll(async () => {
  process.env.NODE_ENV = 'test';
  delete process.env.DEMO_FINTECH_CLIENT_ID;
  delete process.env.DEMO_FINTECH_CLIENT_SECRET;
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(ScoringOrchestratorService)
    .useValue({ execute: jest.fn().mockResolvedValue({ riskAssessment: { riskBand: 'LOW' } }) })
    .compile();
  app = moduleRef.createNestApplication();
  app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true }));
  app.useGlobalFilters(new AllExceptionsFilter());
  await app.init();
  dataSource = app.get(DataSource);
});

afterAll(async () => {
  await app?.close();
});

beforeEach(async () => {
  // The demo fintech is seeded at start-up; add a second one, and put both back to active.
  const fintechs = dataSource.getRepository(FintechEntity);
  await fintechs
    .createQueryBuilder()
    .insert()
    .values({ name: 'Other Fintech', clientId: OTHER.clientId, secretHash: hashSecret(OTHER.clientSecret) })
    .orIgnore()
    .execute();
  await fintechs.createQueryBuilder().update().set({ status: 'active' }).execute();
});

describe('Operator script: list', () => {
  it('shows each fintech with its name, client ID and status', async () => {
    expect(operator('disable', OTHER.clientId).status).toBe(0);

    const listed = operator('list');

    expect(listed.status).toBe(0);
    expect(listed.stdout).toMatch(/Demo fintech\s+dev-partner\s+active\s+bnpl, car_loan, home_loan, sme_lending/);
    expect(listed.stdout).toMatch(/Other Fintech\s+other-fintech\s+disabled\s+-$/m);
  });
});

describe('Operator script: disable and re-enable by client ID', () => {
  it('refuses a disabled fintech a token, and cuts off the access tokens it already holds, with FINTECH_DISABLED', async () => {
    const { accessToken } = (await token(DEMO).expect(201)).body;
    await score(accessToken).expect(201);

    const disabled = operator('disable', DEMO.clientId);

    expect(disabled.status).toBe(0);
    expect(disabled.stdout).toContain('disabled');
    const refusedToken = await token(DEMO).expect(403);
    expect(refusedToken.body.error.code).toBe('FINTECH_DISABLED');
    const refusedCall = await score(accessToken).expect(403);
    expect(refusedCall.body.error.code).toBe('FINTECH_DISABLED');
  });

  it('does not tell a caller with the wrong secret that the fintech is disabled', async () => {
    operator('disable', DEMO.clientId);

    const res = await token({ clientId: DEMO.clientId, clientSecret: 'wrong-secret' }).expect(401);

    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('leaves other fintechs working', async () => {
    operator('disable', DEMO.clientId);

    await token(OTHER).expect(201);
  });

  it('restores access on re-enable, with the same credentials and the token issued before the disable', async () => {
    const { accessToken } = (await token(DEMO).expect(201)).body;
    operator('disable', DEMO.clientId);
    await score(accessToken).expect(403);

    const enabled = operator('enable', DEMO.clientId);

    expect(enabled.status).toBe(0);
    expect(enabled.stdout).toContain('active');
    await token(DEMO).expect(201);
    await score(accessToken).expect(201);
  });

  it('refuses an access token whose fintech no longer exists, as unauthorized', async () => {
    const orphan = app
      .get(JwtService)
      .sign({
        typ: 'access',
        sub: 'gone',
        fintechId: '00000000-0000-4000-8000-0000000000aa',
        clientId: 'gone',
        credentialsVersion: 1,
      });

    const res = await score(orphan).expect(401);

    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('fails clearly for a client ID that does not exist', async () => {
    const res = operator('disable', 'no-such-client');

    expect(res.status).not.toBe(0);
    expect(res.stderr).toContain('No fintech found for no-such-client');
  });

  it('fails with usage for an unknown command or a missing identifier', async () => {
    expect(operator().status).not.toBe(0);
    expect(operator('disable').status).not.toBe(0);
    expect(operator('explode', DEMO.clientId).status).not.toBe(0);
  });
});

describe('Operator script: disable and re-enable by email', () => {
  it('finds the fintech by its developer email, whatever the case', async () => {
    const fintech = await signUp();

    expect(operator('disable', fintech.email.toUpperCase()).status).toBe(0);
    const refused = await token(fintech).expect(403);
    expect(refused.body.error.code).toBe('FINTECH_DISABLED');

    expect(operator('enable', fintech.email.toLowerCase()).status).toBe(0);
    await token(fintech).expect(201);
  });

  it('fails clearly for an email nobody registered', async () => {
    const res = operator('disable', 'nobody@example.com');

    expect(res.status).not.toBe(0);
    expect(res.stderr).toContain('No fintech found for nobody@example.com');
  });
});

describe('A disabled fintech\'s developer', () => {
  it('keeps signing in and sees the status, so they know why their calls are refused', async () => {
    const fintech = await signUp();
    operator('disable', fintech.clientId);

    const session = await request(app.getHttpServer())
      .post('/v1/developer/session')
      .send({ email: fintech.email, password: fintech.password })
      .expect(201);
    const account = await request(app.getHttpServer())
      .get('/v1/developer/fintech')
      .set('Authorization', `Bearer ${session.body.sessionToken}`)
      .expect(200);

    expect(account.body.status).toBe('disabled');
  });
});

describe('Disabling together with rotation', () => {
  it('keeps an access token from before a rotation dead after re-enable, and the new secret works', async () => {
    const fintech = await signUp();
    const { accessToken } = (await token(fintech).expect(201)).body;
    const session = await request(app.getHttpServer())
      .post('/v1/developer/session')
      .send({ email: fintech.email, password: fintech.password })
      .expect(201);
    operator('disable', fintech.clientId);
    const rotated = await request(app.getHttpServer())
      .post('/v1/developer/fintech/secret')
      .set('Authorization', `Bearer ${session.body.sessionToken}`)
      .expect(201);

    operator('enable', fintech.clientId);

    const stale = await score(accessToken).expect(401);
    expect(stale.body.error.code).toBe('UNAUTHORIZED');
    await token({ clientId: fintech.clientId, clientSecret: rotated.body.clientSecret }).expect(201);
  });
});
