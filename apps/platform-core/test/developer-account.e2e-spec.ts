/**
 * E2E: developers sign in and rotate their secret (#25, ACC-2). A developer signs in with the email and password given
 * at sign-up, sees the fintech's account (never the secret) and rotates the secret. After a rotation the old secret and
 * every access token issued before it stop working at once.
 *
 * Over HTTP against a real Postgres, with the scoring pipeline replaced by a stub.
 */

import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter';
import { DeveloperEntity } from '../src/fintech-accounts/developer.entity';
import { FintechEntity } from '../src/fintech-accounts/fintech.entity';
import { ScoringOrchestratorService } from '../src/scoring/scoring-orchestrator.service';

const SCORING_BODY = {
  customerId: '42101-1234567-1',
  dataHolderConnections: [
    { domain: 'banking', institutionId: 'hbl' },
    { domain: 'wallet', institutionId: 'jazzcash' },
  ],
  consents: [{ consentId: '00000000-0000-4000-8000-000000000001', institutionId: 'hbl' }],
};

const DEMO_DEVELOPER = { email: 'developer@demo.gallios.local', password: 'demo-developer-password' };

const ENV_KEYS = [
  'NODE_ENV',
  'SIGNIN_THROTTLE_LIMIT',
  'DEMO_FINTECH_CLIENT_ID',
  'DEMO_FINTECH_CLIENT_SECRET',
];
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
async function startApp(env: Record<string, string | undefined> = {}): Promise<INestApplication> {
  process.env.NODE_ENV = 'test';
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

/** Test setup: an earlier test leaves the demo developer in the database, and the seed never deletes, so start from none. */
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
  await dataSource.query('TRUNCATE TABLE "developer", "fintech" CASCADE');
  await dataSource.destroy();
}

let counter = 0;
function newEmail(): string {
  counter += 1;
  return `dev-${Date.now()}-${counter}@example.com`;
}

const PASSWORD = 'a-long-enough-password';

type Fintech = { email: string; password: string; fintechId: string; clientId: string; clientSecret: string };

async function signUp(server: INestApplication): Promise<Fintech> {
  const body = { name: 'Acme Lending', email: newEmail(), password: PASSWORD };
  const res = await request(server.getHttpServer()).post('/v1/fintechs').send(body).expect(201);
  return { email: body.email, password: body.password, ...res.body };
}

function signIn(server: INestApplication, body: Record<string, unknown>) {
  return request(server.getHttpServer()).post('/v1/developer/session').send(body);
}

async function sessionFor(server: INestApplication, fintech: { email: string; password: string }): Promise<string> {
  const res = await signIn(server, { email: fintech.email, password: fintech.password }).expect(201);
  return res.body.sessionToken;
}

function accessTokenFor(server: INestApplication, clientId: string, clientSecret: string) {
  return request(server.getHttpServer()).post('/v1/auth/token').send({ clientId, clientSecret });
}

async function accessToken(server: INestApplication, clientId: string, clientSecret: string): Promise<string> {
  return (await accessTokenFor(server, clientId, clientSecret).expect(201)).body.accessToken;
}

function score(server: INestApplication, token: string) {
  return request(server.getHttpServer()).post('/v1/scoring/bnpl').set('Authorization', `Bearer ${token}`).send(SCORING_BODY);
}

/** Subscribes a fintech to BNPL, the product `score` calls, so a test can tell a working token from a refused one. */
async function subscribeToBnpl(server: INestApplication, fintech: Fintech): Promise<void> {
  await request(server.getHttpServer())
    .put('/v1/developer/fintech/subscriptions')
    .set('Authorization', `Bearer ${await sessionFor(server, fintech)}`)
    .send({ products: ['bnpl'] })
    .expect(200);
}

function account(server: INestApplication, token: string) {
  return request(server.getHttpServer()).get('/v1/developer/fintech').set('Authorization', `Bearer ${token}`);
}

function rotate(server: INestApplication, token: string) {
  return request(server.getHttpServer()).post('/v1/developer/fintech/secret').set('Authorization', `Bearer ${token}`);
}

describe('POST /v1/developer/session: sign in', () => {
  it('returns a developer session for the email and password given at sign-up', async () => {
    const server = await startApp();
    const fintech = await signUp(server);

    const res = await signIn(server, { email: fintech.email, password: fintech.password }).expect(201);

    expect(res.body).toEqual({ sessionToken: expect.any(String), expiresIn: 28800 });
  });

  it('ignores the case of the email and spaces around it', async () => {
    const server = await startApp();
    const fintech = await signUp(server);

    await signIn(server, { email: `  ${fintech.email.toUpperCase()} `, password: fintech.password }).expect(201);
  });

  it.each([
    ['a wrong password', (f: Fintech) => ({ email: f.email, password: 'not-the-password' })],
    ['an unknown email', (f: Fintech) => ({ email: `nobody-${f.email}`, password: f.password })],
    ['a missing password', (f: Fintech) => ({ email: f.email })],
    ['a missing body', () => ({})],
    ['a password that is not text', (f: Fintech) => ({ email: f.email, password: { $ne: '' } })],
  ])('answers UNAUTHORIZED for %s', async (_label, body) => {
    const server = await startApp();
    const fintech = await signUp(server);

    const res = await signIn(server, body(fintech)).expect(401);

    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('limits sign-in per IP address, answering TOO_MANY_REQUESTS with a Retry-After hint', async () => {
    const server = await startApp({ SIGNIN_THROTTLE_LIMIT: '3' });
    const fintech = await signUp(server);

    for (let i = 0; i < 3; i += 1) await signIn(server, { email: fintech.email, password: 'wrong-password' }).expect(401);
    const res = await signIn(server, { email: fintech.email, password: fintech.password }).expect(429);

    expect(res.body.error.code).toBe('TOO_MANY_REQUESTS');
    expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
  });
});

describe('developer sessions and access tokens', () => {
  it('refuses a developer session on the product API', async () => {
    const server = await startApp();
    const fintech = await signUp(server);
    const session = await sessionFor(server, fintech);

    const res = await score(server, session).expect(401);

    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('refuses an access token on the account view and on rotation', async () => {
    const server = await startApp();
    const fintech = await signUp(server);
    const token = await accessToken(server, fintech.clientId, fintech.clientSecret);

    expect((await account(server, token).expect(401)).body.error.code).toBe('UNAUTHORIZED');
    expect((await rotate(server, token).expect(401)).body.error.code).toBe('UNAUTHORIZED');
  });

  it('refuses a developer call with no session or a garbled one', async () => {
    const server = await startApp();

    await request(server.getHttpServer()).get('/v1/developer/fintech').expect(401);
    await account(server, 'not-a-session').expect(401);
  });
});

describe('GET /v1/developer/fintech: the account view', () => {
  it('shows name, client ID, status, subscriptions and last rotation time, and never the secret', async () => {
    const server = await startApp();
    const fintech = await signUp(server);
    const session = await sessionFor(server, fintech);

    const res = await account(server, session).expect(200);

    expect(res.body).toEqual({
      fintechId: fintech.fintechId,
      name: 'Acme Lending',
      clientId: fintech.clientId,
      status: 'active',
      subscriptions: [],
      lastRotatedAt: null,
    });
    expect(JSON.stringify(res.body)).not.toContain(fintech.clientSecret);
  });

  it('shows each developer only their own fintech', async () => {
    const server = await startApp();
    const first = await signUp(server);
    const second = await signUp(server);

    const res = await account(server, await sessionFor(server, second)).expect(200);

    expect(res.body.clientId).toBe(second.clientId);
    expect(res.body.clientId).not.toBe(first.clientId);
  });
});

describe('POST /v1/developer/fintech/secret: rotate', () => {
  it('returns a new secret once, which gets access tokens', async () => {
    const server = await startApp();
    const fintech = await signUp(server);
    await subscribeToBnpl(server, fintech);
    const session = await sessionFor(server, fintech);

    const res = await rotate(server, session).expect(201);

    expect(res.body).toEqual({
      clientId: fintech.clientId,
      clientSecret: expect.stringMatching(/^gals_/),
      rotatedAt: expect.any(String),
    });
    expect(res.body.clientSecret).not.toBe(fintech.clientSecret);
    const token = await accessToken(server, fintech.clientId, res.body.clientSecret);
    await score(server, token).expect(201);
  });

  it('stops the old secret and every access token issued before the rotation at once', async () => {
    const server = await startApp();
    const fintech = await signUp(server);
    await subscribeToBnpl(server, fintech);
    const oldToken = await accessToken(server, fintech.clientId, fintech.clientSecret);
    const anotherOldToken = await accessToken(server, fintech.clientId, fintech.clientSecret);
    await score(server, oldToken).expect(201);
    const session = await sessionFor(server, fintech);

    await rotate(server, session).expect(201);

    for (const token of [oldToken, anotherOldToken]) {
      const res = await score(server, token).expect(401);
      expect(res.body.error.code).toBe('UNAUTHORIZED');
    }
    const refused = await accessTokenFor(server, fintech.clientId, fintech.clientSecret).expect(401);
    expect(refused.body.error.code).toBe('UNAUTHORIZED');
  });

  it('leaves the developer session working, and shows the rotation time and never the new secret', async () => {
    const server = await startApp();
    const fintech = await signUp(server);
    await subscribeToBnpl(server, fintech);
    const session = await sessionFor(server, fintech);

    const rotated = (await rotate(server, session).expect(201)).body;
    const res = await account(server, session).expect(200);

    expect(res.body.lastRotatedAt).toBe(rotated.rotatedAt);
    expect(JSON.stringify(res.body)).not.toContain(rotated.clientSecret);
  });

  it('invalidates the previous secret again on each rotation', async () => {
    const server = await startApp();
    const fintech = await signUp(server);
    await subscribeToBnpl(server, fintech);
    const session = await sessionFor(server, fintech);

    const first = (await rotate(server, session).expect(201)).body;
    const tokenAfterFirst = await accessToken(server, fintech.clientId, first.clientSecret);
    const second = (await rotate(server, session).expect(201)).body;

    await score(server, tokenAfterFirst).expect(401);
    await accessTokenFor(server, fintech.clientId, first.clientSecret).expect(401);
    await score(server, await accessToken(server, fintech.clientId, second.clientSecret)).expect(201);
  });

  it('does not touch another fintech', async () => {
    const server = await startApp();
    const first = await signUp(server);
    await subscribeToBnpl(server, first);
    const second = await signUp(server);
    await subscribeToBnpl(server, second);
    const secondToken = await accessToken(server, second.clientId, second.clientSecret);

    await rotate(server, await sessionFor(server, first)).expect(201);

    await score(server, secondToken).expect(201);
    await accessTokenFor(server, second.clientId, second.clientSecret).expect(201);
  });
});

describe('the seeded demo developer', () => {
  it('can sign in locally and see the demo fintech account', async () => {
    const server = await startApp({ DEMO_FINTECH_CLIENT_ID: undefined, DEMO_FINTECH_CLIENT_SECRET: undefined });

    const session = await sessionFor(server, DEMO_DEVELOPER);
    const res = await account(server, session).expect(200);

    expect(res.body.clientId).toBe('dev-partner');
    expect(res.body.name).toBe('Demo fintech');
  });

  it('is not seeded in production', async () => {
    await removeAllFintechs();
    const server = await startApp({
      NODE_ENV: 'production',
      DEMO_FINTECH_CLIENT_ID: 'demo-hosted',
      DEMO_FINTECH_CLIENT_SECRET: 'a-secret-chosen-for-this-deploy',
    });

    await signIn(server, DEMO_DEVELOPER).expect(401);
  });
});
