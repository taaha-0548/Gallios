/**
 * E2E: product API calls are rate-limited per fintech, not per IP address (#29, ACC-7). Sign-up, sign-in and the token
 * call stay limited per IP address.
 *
 * Every request in this suite comes from the same IP address (supertest's loopback), so any test where two fintechs
 * each get their own allowance proves the limit is not per IP. Over HTTP against a real Postgres, with the scoring
 * pipeline replaced by a stub.
 */

import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter';
import { ScoringOrchestratorService } from '../src/scoring/scoring-orchestrator.service';

const PASSWORD = 'a-long-enough-password';
const SCORING_BODY = {
  customerId: '42101-1234567-1',
  dataHolderConnections: [
    { domain: 'banking', institutionId: 'hbl' },
    { domain: 'wallet', institutionId: 'jazzcash' },
  ],
  consents: [{ consentId: '00000000-0000-4000-8000-000000000001', institutionId: 'hbl' }],
};

const ENV_KEYS = ['NODE_ENV', 'THROTTLE_LIMIT', 'FINTECH_THROTTLE_LIMIT', 'SIGNUP_THROTTLE_LIMIT'];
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
  for (const key of ['THROTTLE_LIMIT', 'FINTECH_THROTTLE_LIMIT']) delete process.env[key];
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

let counter = 0;

/** Signs a fintech up, subscribes it to every product and returns an access token for it. */
async function newFintech(server: INestApplication): Promise<{ accessToken: string }> {
  counter += 1;
  const email = `dev-${Date.now()}-${counter}@example.com`;
  const http = server.getHttpServer();
  const credentials = (await request(http).post('/v1/fintechs').send({ name: 'Acme Lending', email, password: PASSWORD }).expect(201))
    .body;
  const session = (await request(http).post('/v1/developer/session').send({ email, password: PASSWORD }).expect(201)).body;
  await request(http)
    .put('/v1/developer/fintech/subscriptions')
    .set('Authorization', `Bearer ${session.sessionToken}`)
    .send({ products: ['bnpl', 'car_loan', 'home_loan', 'sme_lending'] })
    .expect(200);
  const token = await request(http)
    .post('/v1/auth/token')
    .send({ clientId: credentials.clientId, clientSecret: credentials.clientSecret })
    .expect(201);
  return { accessToken: token.body.accessToken };
}

function score(server: INestApplication, accessToken: string, path = 'bnpl') {
  return request(server.getHttpServer())
    .post(`/v1/scoring/${path}`)
    .set('Authorization', `Bearer ${accessToken}`)
    .send(SCORING_BODY);
}

describe('Product API rate limit: per fintech', () => {
  it('gives two fintechs calling from the same IP address each their own allowance', async () => {
    const server = await startApp({ FINTECH_THROTTLE_LIMIT: '3' });
    const first = await newFintech(server);
    const second = await newFintech(server);

    for (let i = 0; i < 3; i += 1) await score(server, first.accessToken).expect(201);
    await score(server, first.accessToken).expect(429);

    // The first fintech is out of calls; the second has not used any, from the same IP address.
    for (let i = 0; i < 3; i += 1) await score(server, second.accessToken).expect(201);
    await score(server, second.accessToken).expect(429);
  });

  it('answers TOO_MANY_REQUESTS with a Retry-After hint when a fintech goes over its limit', async () => {
    const server = await startApp({ FINTECH_THROTTLE_LIMIT: '2' });
    const { accessToken } = await newFintech(server);

    await score(server, accessToken).expect(201);
    await score(server, accessToken).expect(201);
    const res = await score(server, accessToken).expect(429);

    expect(res.body.error.code).toBe('TOO_MANY_REQUESTS');
    expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('counts all of a fintech\'s product calls against one allowance, whatever the product', async () => {
    const server = await startApp({ FINTECH_THROTTLE_LIMIT: '3' });
    const { accessToken } = await newFintech(server);

    await score(server, accessToken, 'bnpl').expect(201);
    await score(server, accessToken, 'car-loan').expect(201);
    await score(server, accessToken, 'home-loan').expect(201);
    await score(server, accessToken, 'sme-lending').expect(429);
  });

  it('allows 100 product calls a minute by default', async () => {
    const server = await startApp();
    const { accessToken } = await newFintech(server);

    for (let i = 0; i < 100; i += 1) await score(server, accessToken).expect(201);
    await score(server, accessToken).expect(429);
  });

  it('does not count a fintech\'s product calls against the per-IP limit', async () => {
    const server = await startApp({ THROTTLE_LIMIT: '4', FINTECH_THROTTLE_LIMIT: '20' });
    const { accessToken } = await newFintech(server);

    for (let i = 0; i < 10; i += 1) await score(server, accessToken).expect(201);
  });
});

describe('Token, sign-up and sign-in rate limits: still per IP address', () => {
  it('limits the token call per IP address, whichever fintech asks', async () => {
    const server = await startApp({ THROTTLE_LIMIT: '4', FINTECH_THROTTLE_LIMIT: '100' });
    // newFintech spends one token call each: two fintechs use two of the four.
    const first = await newFintech(server);
    await newFintech(server);

    await request(server.getHttpServer()).post('/v1/auth/token').send({ clientId: 'nope', clientSecret: 'nope' }).expect(401);
    await request(server.getHttpServer()).post('/v1/auth/token').send({ clientId: 'nope', clientSecret: 'nope' }).expect(401);
    const res = await request(server.getHttpServer())
      .post('/v1/auth/token')
      .send({ clientId: 'nope', clientSecret: 'nope' })
      .expect(429);

    expect(res.body.error.code).toBe('TOO_MANY_REQUESTS');
    expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
    // ... while a fintech that already holds a token keeps calling the product API.
    await score(server, first.accessToken).expect(201);
  });

  it('does not let a fintech\'s access token lift the sign-up limit', async () => {
    const server = await startApp({ SIGNUP_THROTTLE_LIMIT: '2' });
    const { accessToken } = await newFintech(server); // spends one sign-up

    const attempt = () =>
      request(server.getHttpServer())
        .post('/v1/fintechs')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ name: 'x', email: 'bad', password: 'p' });
    await attempt().expect(400);
    await attempt().expect(429);
  });
});
