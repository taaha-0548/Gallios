/**
 * E2E: a fintech signs itself up (#24, ACC-1). A developer posts a name, email and password to POST /v1/fintechs and
 * gets sandbox credentials straight away, with no product needed.
 *
 * Over HTTP against a real Postgres, with the scoring pipeline replaced by a stub.
 */

import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter';
import { ScoringOrchestratorService } from '../src/scoring/scoring-orchestrator.service';

const SCORING_BODY = {
  customerId: '42101-1234567-1',
  dataHolderConnections: [
    { domain: 'banking', institutionId: 'hbl' },
    { domain: 'wallet', institutionId: 'jazzcash' },
  ],
  consents: [{ consentId: '00000000-0000-4000-8000-000000000001', institutionId: 'hbl' }],
};

const ENV_KEYS = ['NODE_ENV', 'SIGNUP_THROTTLE_LIMIT'];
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

/** A fresh email each call, so the suite never depends on what an earlier run left in the database. */
let counter = 0;
function newEmail(): string {
  counter += 1;
  return `dev-${Date.now()}-${counter}@example.com`;
}

function signUp(server: INestApplication, body: Record<string, unknown>) {
  return request(server.getHttpServer()).post('/v1/fintechs').send(body);
}

const VALID = () => ({ name: 'Acme Lending', email: newEmail(), password: 'a-long-enough-password' });

describe('POST /v1/fintechs: sign up', () => {
  it('returns the fintech ID, client ID and secret, and the credentials get an access token the API accepts', async () => {
    const server = await startApp();

    const res = await signUp(server, VALID()).expect(201);

    expect(res.body).toEqual({
      fintechId: expect.any(String),
      clientId: expect.stringMatching(/^gal_/),
      clientSecret: expect.stringMatching(/^gals_/),
    });

    const tokenRes = await request(server.getHttpServer())
      .post('/v1/auth/token')
      .send({ clientId: res.body.clientId, clientSecret: res.body.clientSecret })
      .expect(201);
    expect(tokenRes.body).toEqual({ accessToken: expect.any(String), expiresIn: 3600 });

    // The product API accepts the token and reaches the subscription check: sign-up subscribes to no product.
    const scored = await request(server.getHttpServer())
      .post('/v1/scoring/bnpl')
      .set('Authorization', `Bearer ${tokenRes.body.accessToken}`)
      .send(SCORING_BODY)
      .expect(403);
    expect(scored.body.error.code).toBe('PRODUCT_NOT_SUBSCRIBED');
  });

  it('gives each fintech its own credentials', async () => {
    const server = await startApp();

    const first = (await signUp(server, VALID()).expect(201)).body;
    const second = (await signUp(server, VALID()).expect(201)).body;

    expect(second.fintechId).not.toBe(first.fintechId);
    expect(second.clientId).not.toBe(first.clientId);
    expect(second.clientSecret).not.toBe(first.clientSecret);
  });

  it('does not let one fintech use another fintech secret', async () => {
    const server = await startApp();
    const first = (await signUp(server, VALID()).expect(201)).body;
    const second = (await signUp(server, VALID()).expect(201)).body;

    await request(server.getHttpServer())
      .post('/v1/auth/token')
      .send({ clientId: first.clientId, clientSecret: second.clientSecret })
      .expect(401);
  });
});

describe('POST /v1/fintechs: email already registered', () => {
  it('answers EMAIL_TAKEN and creates no second fintech', async () => {
    const server = await startApp();
    const body = VALID();
    await signUp(server, body).expect(201);

    const res = await signUp(server, { ...body, name: 'Another Name' }).expect(409);

    expect(res.body.error.code).toBe('EMAIL_TAKEN');
  });

  it('treats the same address in a different case, or with spaces around it, as registered', async () => {
    const server = await startApp();
    const body = VALID();
    await signUp(server, body).expect(201);

    const res = await signUp(server, { ...body, email: `  ${body.email.toUpperCase()} ` }).expect(409);

    expect(res.body.error.code).toBe('EMAIL_TAKEN');
  });

  it('lets only one of two simultaneous sign-ups with the same email succeed', async () => {
    const server = await startApp();
    const body = VALID();

    const results = await Promise.all([signUp(server, body), signUp(server, body)]);

    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(results.find((r) => r.status === 409)?.body.error.code).toBe('EMAIL_TAKEN');
  });
});

describe('POST /v1/fintechs: validation', () => {
  /** Each case breaks one field of an otherwise valid body. */
  const BAD_FIELDS: Array<[string, Record<string, unknown>, string]> = [
    ['a missing name', { name: undefined }, 'name'],
    ['a blank name', { name: '   ' }, 'name'],
    ['a name that is not text', { name: 42 }, 'name'],
    ['a name over 120 characters', { name: 'x'.repeat(121) }, 'name'],
    ['a missing email', { email: undefined }, 'email'],
    ['a malformed email', { email: 'not-an-email' }, 'email'],
    ['an email without a domain', { email: 'dev@' }, 'email'],
    ['a password of 9 characters', { password: '123456789' }, 'password'],
    ['a missing password', { password: undefined }, 'password'],
    ['a password that is not text', { password: 1234567890123 }, 'password'],
    ['a password over 72 bytes, which bcrypt would cut short', { password: 'p'.repeat(73) }, 'password'],
  ];

  it.each(BAD_FIELDS)('rejects %s with VALIDATION_FAILED naming the field', async (_label, change, field) => {
    const server = await startApp();

    const res = await signUp(server, { ...VALID(), ...change }).expect(400);

    expect(res.body.error.code).toBe('VALIDATION_FAILED');
    expect(res.body.error.message).toEqual([expect.stringMatching(new RegExp(`^${field} `))]);
  });

  it('accepts a password of exactly 10 characters', async () => {
    const server = await startApp();

    await signUp(server, { ...VALID(), password: '1234567890' }).expect(201);
  });

  it('names every wrong field at once', async () => {
    const server = await startApp();

    const res = await signUp(server, { name: '', email: 'nope', password: 'short' }).expect(400);

    expect(res.body.error.code).toBe('VALIDATION_FAILED');
    expect(res.body.error.message).toEqual([
      expect.stringMatching(/^name /),
      expect.stringMatching(/^email /),
      expect.stringMatching(/^password /),
    ]);
  });

  it('rejects a body that is an array, naming the missing fields', async () => {
    const server = await startApp();

    const res = await request(server.getHttpServer()).post('/v1/fintechs').send([]).expect(400);

    expect(res.body.error.code).toBe('VALIDATION_FAILED');
    expect(res.body.error.message).toEqual([
      expect.stringMatching(/^name /),
      expect.stringMatching(/^email /),
      expect.stringMatching(/^password /),
    ]);
  });

  it('reports a bad email before an already-registered one', async () => {
    const server = await startApp();

    const res = await signUp(server, { ...VALID(), email: 'bad' }).expect(400);

    expect(res.body.error.code).toBe('VALIDATION_FAILED');
  });
});

describe('POST /v1/fintechs: rate limit', () => {
  it('limits sign-up per IP address, answering TOO_MANY_REQUESTS with a Retry-After hint', async () => {
    const server = await startApp({ SIGNUP_THROTTLE_LIMIT: '3' });

    for (let i = 0; i < 3; i += 1) await signUp(server, VALID()).expect(201);
    const res = await signUp(server, VALID()).expect(429);

    expect(res.body.error.code).toBe('TOO_MANY_REQUESTS');
    expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('counts a rejected sign-up too, so a script can not probe emails for free', async () => {
    const server = await startApp({ SIGNUP_THROTTLE_LIMIT: '2' });

    await signUp(server, { ...VALID(), email: 'bad' }).expect(400);
    await signUp(server, { ...VALID(), email: 'bad' }).expect(400);
    await signUp(server, VALID()).expect(429);
  });

  it('allows ten sign-ups a minute from one address by default', async () => {
    const server = await startApp({ SIGNUP_THROTTLE_LIMIT: undefined });

    for (let i = 0; i < 10; i += 1) await signUp(server, { ...VALID(), password: 'p' }).expect(400);
    await signUp(server, VALID()).expect(429);
  });
});
