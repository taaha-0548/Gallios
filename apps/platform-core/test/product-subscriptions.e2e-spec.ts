/**
 * E2E: a fintech calls only the products it subscribes to (#26, ACC-3). A new fintech subscribes to nothing. A signed-in
 * developer replaces the list of subscribed products whenever they like, and the next call follows the new list. A call
 * for a product the fintech does not subscribe to is refused before any institution's data is read.
 *
 * Over HTTP against a real Postgres, with the scoring pipeline replaced by a stub: the stub is what reads institution
 * data, so a refused call must never reach it.
 */

import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter';
import { ScoringOrchestratorService } from '../src/scoring/scoring-orchestrator.service';

const BODIES = {
  bnpl: {
    customerId: '42101-1234567-1',
    dataHolderConnections: [
      { domain: 'banking', institutionId: 'hbl' },
      { domain: 'wallet', institutionId: 'jazzcash' },
    ],
    consents: [{ consentId: '00000000-0000-4000-8000-000000000001', institutionId: 'hbl' }],
  },
};
const BODY = BODIES.bnpl;

/** The four products, as a URL path segment and as the product key a fintech subscribes to. */
const PRODUCTS = [
  { path: 'bnpl', key: 'bnpl' },
  { path: 'car-loan', key: 'car_loan' },
  { path: 'home-loan', key: 'home_loan' },
  { path: 'sme-lending', key: 'sme_lending' },
];

const DEMO_DEVELOPER = { email: 'developer@demo.gallios.local', password: 'demo-developer-password' };

const ENV_KEYS = ['NODE_ENV', 'ENABLE_DEBUG_ROUTES', 'DEMO_FINTECH_CLIENT_ID', 'DEMO_FINTECH_CLIENT_SECRET'];
const savedEnv = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));
let app: INestApplication | undefined;
let execute: jest.Mock;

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
  execute = jest.fn().mockResolvedValue({ riskAssessment: { riskBand: 'LOW' } });
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(ScoringOrchestratorService)
    .useValue({ execute })
    .compile();
  app = moduleRef.createNestApplication();
  app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true }));
  app.useGlobalFilters(new AllExceptionsFilter());
  await app.init();
  return app;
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

async function sessionFor(server: INestApplication, developer: { email: string; password: string }): Promise<string> {
  const res = await request(server.getHttpServer()).post('/v1/developer/session').send(developer).expect(201);
  return res.body.sessionToken;
}

async function accessToken(server: INestApplication, clientId: string, clientSecret: string): Promise<string> {
  const res = await request(server.getHttpServer()).post('/v1/auth/token').send({ clientId, clientSecret }).expect(201);
  return res.body.accessToken;
}

function score(server: INestApplication, token: string, path = 'bnpl') {
  return request(server.getHttpServer()).post(`/v1/scoring/${path}`).set('Authorization', `Bearer ${token}`).send(BODY);
}

function account(server: INestApplication, session: string) {
  return request(server.getHttpServer()).get('/v1/developer/fintech').set('Authorization', `Bearer ${session}`);
}

function subscribe(server: INestApplication, token: string, body: unknown) {
  return request(server.getHttpServer())
    .put('/v1/developer/fintech/subscriptions')
    .set('Authorization', `Bearer ${token}`)
    .send(body as object);
}

describe('a new fintech', () => {
  it.each(PRODUCTS)('is refused $path with PRODUCT_NOT_SUBSCRIBED, and no institution data is read', async ({ path }) => {
    const server = await startApp();
    const fintech = await signUp(server);
    const token = await accessToken(server, fintech.clientId, fintech.clientSecret);

    const res = await score(server, token, path).expect(403);

    expect(res.body.error).toMatchObject({ code: 'PRODUCT_NOT_SUBSCRIBED', statusCode: 403 });
    expect(execute).not.toHaveBeenCalled();
  });
});

describe('PUT /v1/developer/fintech/subscriptions', () => {
  it('lets the fintech call the products it subscribes to from the next call, and no others', async () => {
    const server = await startApp();
    const fintech = await signUp(server);
    const token = await accessToken(server, fintech.clientId, fintech.clientSecret);
    const session = await sessionFor(server, fintech);

    const res = await subscribe(server, session, { products: ['bnpl', 'car_loan'] }).expect(200);

    expect(res.body).toEqual({ subscriptions: ['bnpl', 'car_loan'] });
    await score(server, token, 'bnpl').expect(201);
    await score(server, token, 'car-loan').expect(201);
    const refused = await score(server, token, 'home-loan').expect(403);
    expect(refused.body.error.code).toBe('PRODUCT_NOT_SUBSCRIBED');
  });

  it('replaces the list, so a dropped product is refused from the next call', async () => {
    const server = await startApp();
    const fintech = await signUp(server);
    const token = await accessToken(server, fintech.clientId, fintech.clientSecret);
    const session = await sessionFor(server, fintech);
    await subscribe(server, session, { products: ['bnpl', 'car_loan'] }).expect(200);
    await score(server, token, 'bnpl').expect(201);

    await subscribe(server, session, { products: ['car_loan', 'sme_lending'] }).expect(200);

    expect((await score(server, token, 'bnpl').expect(403)).body.error.code).toBe('PRODUCT_NOT_SUBSCRIBED');
    await score(server, token, 'car-loan').expect(201);
    await score(server, token, 'sme-lending').expect(201);
  });

  it('allows an empty list, which drops every product', async () => {
    const server = await startApp();
    const fintech = await signUp(server);
    const token = await accessToken(server, fintech.clientId, fintech.clientSecret);
    const session = await sessionFor(server, fintech);
    await subscribe(server, session, { products: ['bnpl'] }).expect(200);

    const res = await subscribe(server, session, { products: [] }).expect(200);

    expect(res.body).toEqual({ subscriptions: [] });
    await score(server, token, 'bnpl').expect(403);
  });

  it('shows the subscriptions in the account view', async () => {
    const server = await startApp();
    const fintech = await signUp(server);
    const session = await sessionFor(server, fintech);

    await subscribe(server, session, { products: ['home_loan', 'bnpl'] }).expect(200);

    expect((await account(server, session).expect(200)).body.subscriptions).toEqual(['home_loan', 'bnpl']);
  });

  it('counts a product listed twice once', async () => {
    const server = await startApp();
    const fintech = await signUp(server);
    const session = await sessionFor(server, fintech);

    const res = await subscribe(server, session, { products: ['bnpl', 'bnpl'] }).expect(200);

    expect(res.body).toEqual({ subscriptions: ['bnpl'] });
  });

  it("changes only the caller's own fintech", async () => {
    const server = await startApp();
    const first = await signUp(server);
    const second = await signUp(server);
    const secondToken = await accessToken(server, second.clientId, second.clientSecret);

    await subscribe(server, await sessionFor(server, first), { products: ['bnpl'] }).expect(200);

    await score(server, secondToken, 'bnpl').expect(403);
  });
});

describe('PUT /v1/developer/fintech/subscriptions: bad requests', () => {
  it.each([
    ['a product that is not in the product config', { products: ['bnpl', 'crypto_loan'] }],
    ['a product that is not text', { products: [1] }],
    ['products that are not an array', { products: 'bnpl' }],
    ['no products field', {}],
    ['a body with the products under another name', { subscriptions: ['bnpl'] }],
  ])('answers VALIDATION_FAILED, naming the field, for %s', async (_label, body) => {
    const server = await startApp();
    const fintech = await signUp(server);
    const token = await accessToken(server, fintech.clientId, fintech.clientSecret);
    const session = await sessionFor(server, fintech);
    await subscribe(server, session, { products: ['car_loan'] }).expect(200);

    const res = await subscribe(server, session, body).expect(400);

    expect(res.body.error.code).toBe('VALIDATION_FAILED');
    expect(JSON.stringify(res.body.error.message)).toContain('products');
    // The refused change leaves the subscriptions as they were.
    await score(server, token, 'car-loan').expect(201);
  });

  it('refuses an access token and an anonymous call with UNAUTHORIZED', async () => {
    const server = await startApp();
    const fintech = await signUp(server);
    const token = await accessToken(server, fintech.clientId, fintech.clientSecret);

    const withToken = await subscribe(server, token, { products: ['bnpl'] }).expect(401);
    const anonymous = await request(server.getHttpServer())
      .put('/v1/developer/fintech/subscriptions')
      .send({ products: ['bnpl'] })
      .expect(401);

    expect(withToken.body.error.code).toBe('UNAUTHORIZED');
    expect(anonymous.body.error.code).toBe('UNAUTHORIZED');
    await score(server, token, 'bnpl').expect(403);
  });
});

describe('the seeded demo fintech', () => {
  it('subscribes to all four products, so gallio-web keeps working', async () => {
    const server = await startApp({ DEMO_FINTECH_CLIENT_ID: undefined, DEMO_FINTECH_CLIENT_SECRET: undefined });
    const token = await accessToken(server, 'dev-partner', 'dev-secret-change-me');

    for (const { path } of PRODUCTS) await score(server, token, path).expect(201);

    const session = await sessionFor(server, DEMO_DEVELOPER);
    expect((await account(server, session).expect(200)).body.subscriptions).toEqual(PRODUCTS.map((p) => p.key));
  });
});

describe('POST /internal/debug/aggregate', () => {
  it('is refused with PRODUCT_NOT_SUBSCRIBED for a product the fintech does not subscribe to, as it reads institution data too', async () => {
    const server = await startApp({ ENABLE_DEBUG_ROUTES: 'true' });
    const fintech = await signUp(server);
    const token = await accessToken(server, fintech.clientId, fintech.clientSecret);
    await subscribe(server, await sessionFor(server, fintech), { products: ['bnpl'] }).expect(200);

    const res = await request(server.getHttpServer())
      .post('/internal/debug/aggregate')
      .set('Authorization', `Bearer ${token}`)
      .send({ ...BODY, useCase: 'car_loan' })
      .expect(403);

    expect(res.body.error.code).toBe('PRODUCT_NOT_SUBSCRIBED');
  });
});
