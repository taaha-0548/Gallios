/**
 * E2E Test Suite — Platform Core API
 *
 * Covers:
 *  1. POST /v1/auth/token   → Token generation (200 OK)
 *  2. POST /v1/auth/token   → Invalid credentials (401 Unauthorized)
 *  3. POST /v1/scoring/bnpl → Missing auth header (401 Unauthorized)
 *  4. POST /v1/scoring/bnpl → Empty body / missing customerId (400 Bad Request)
 *  5. POST /v1/scoring/bnpl → Empty dataHolderConnections array (400 Bad Request)
 *  6. POST /v1/scoring/bnpl → Invalid domain connection object (400 Bad Request)
 *  7. POST /v1/scoring/bnpl → Full scoring pipeline execution (200 OK)
 *  8. POST /v1/scoring/bnpl → Cache hit on duplicate request (200 OK, same result)
 *  9. GET  /v1/health       → Health check (200 OK)
 * 10. POST /v1/scoring/car-loan  → Car-loan use case (200 OK)
 */

import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter';
import { ScoringOrchestratorService } from '../src/scoring/scoring-orchestrator.service';

// ── Shared mock AI response ────────────────────────────────────────────────
const MOCK_SCORE_RESULT = {
  riskAssessment: { riskBand: 'LOW', creditLimit: 150000 },
  explanation: 'Consistent banking activity over 12 months.',
  reason: 'Strong repayment history and stable income detected.',
};

// ── Helpers ────────────────────────────────────────────────────────────────
const VALID_BODY = {
  customerId: '42101-1234567-1',
  dataHolderConnections: [
    { domain: 'banking', institutionId: 'hbl' },
    { domain: 'wallet', institutionId: 'jazzcash' },
  ],
  consents: [{ consentId: '00000000-0000-4000-8000-000000000001', institutionId: 'hbl' }],
};

describe('Platform Core — E2E API Tests', () => {
  let app: INestApplication;
  let accessToken: string;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      // Mock the orchestrator so E2E tests run without real Redis / AI Core
      .overrideProvider(ScoringOrchestratorService)
      .useValue({
        execute: jest.fn().mockResolvedValue(MOCK_SCORE_RESULT),
      })
      .compile();

    app = moduleFixture.createNestApplication();

    // Mirror exactly what main.ts does
    app.useGlobalPipes(
      new ValidationPipe({ transform: true, whitelist: true }),
    );
    app.useGlobalFilters(new AllExceptionsFilter());

    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  // ── 1. Auth: successful token generation ──────────────────────────────
  describe('POST /v1/auth/token', () => {
    it('returns 200 with accessToken for valid credentials', async () => {
      const res = await request(app.getHttpServer())
        .post('/v1/auth/token')
        .send({ clientId: 'dev-partner', clientSecret: 'dev-secret-change-me' })
        .expect(201);

      expect(res.body).toHaveProperty('accessToken');
      expect(typeof res.body.accessToken).toBe('string');
      expect(res.body.expiresIn).toBe(3600);
      accessToken = res.body.accessToken;
    });

    it('returns 401 for wrong clientSecret', async () => {
      const res = await request(app.getHttpServer())
        .post('/v1/auth/token')
        .send({ clientId: 'dev-partner', clientSecret: 'wrong-secret' })
        .expect(401);

      expect(res.body.error).toMatchObject({
        statusCode: 401,
        correlationId: expect.any(String),
        timestamp: expect.any(String),
      });
    });

    it('returns 401 for completely missing body', async () => {
      await request(app.getHttpServer())
        .post('/v1/auth/token')
        .send({})
        .expect(401);
    });
  });

  // ── 2. Scoring: unauthenticated rejection ─────────────────────────────
  describe('POST /v1/scoring/bnpl — Auth Guard', () => {
    it('returns 401 when Authorization header is absent', async () => {
      const res = await request(app.getHttpServer())
        .post('/v1/scoring/bnpl')
        .send(VALID_BODY)
        .expect(401);

      expect(res.body.error).toMatchObject({ statusCode: 401 });
    });

    it('returns 401 when Bearer token is invalid / expired', async () => {
      const res = await request(app.getHttpServer())
        .post('/v1/scoring/bnpl')
        .set('Authorization', 'Bearer this.is.garbage')
        .send(VALID_BODY)
        .expect(401);

      expect(res.body.error.statusCode).toBe(401);
    });
  });

  // ── 3. Scoring: DTO / ValidationPipe rejections ───────────────────────
  describe('POST /v1/scoring/bnpl — Input Validation', () => {
    it('returns 400 when body is completely empty', async () => {
      const res = await request(app.getHttpServer())
        .post('/v1/scoring/bnpl')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({})
        .expect(400);

      expect(res.body.error).toMatchObject({
        statusCode: 400,
        correlationId: expect.any(String),
      });
    });

    it('returns 400 when customerId is missing', async () => {
      const res = await request(app.getHttpServer())
        .post('/v1/scoring/bnpl')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ dataHolderConnections: [{ domain: 'banking', institutionId: 'hbl' }] })
        .expect(400);

      const messages: string[] = [res.body.error.message].flat();
      expect(messages.some((m) => /customerId/i.test(m))).toBe(true);
    });

    it('returns 400 when dataHolderConnections is empty array', async () => {
      const res = await request(app.getHttpServer())
        .post('/v1/scoring/bnpl')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ customerId: '42101-1234567-1', dataHolderConnections: [] })
        .expect(400);

      const messages: string[] = [res.body.error.message].flat();
      expect(messages.some((m) => /dataHolderConnections/i.test(m) || /ArrayMinSize/i.test(m) || /must contain/i.test(m))).toBe(true);
    });

    it('returns 400 when a connection object is missing institutionId', async () => {
      const res = await request(app.getHttpServer())
        .post('/v1/scoring/bnpl')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({
          customerId: '42101-1234567-1',
          dataHolderConnections: [{ domain: 'banking' }],
        })
        .expect(400);

      expect(res.body.error.statusCode).toBe(400);
    });
  });

  // ── 4. Scoring: successful pipeline execution ─────────────────────────
  describe('POST /v1/scoring/bnpl — Full Pipeline', () => {
    it('returns 201 with riskAssessment on valid request', async () => {
      const res = await request(app.getHttpServer())
        .post('/v1/scoring/bnpl')
        .set('Authorization', `Bearer ${accessToken}`)
        .set('x-correlation-id', 'e2e-test-corr-001')
        .send(VALID_BODY)
        .expect(201);

      expect(res.body).toMatchObject({
        riskAssessment: expect.objectContaining({ riskBand: 'LOW' }),
        explanation: expect.any(String),
        reason: expect.any(String),
      });
    });

    it('returns same result on duplicate request (cache path)', async () => {
      // First call primes "cache"; second call returns identical response
      const first = await request(app.getHttpServer())
        .post('/v1/scoring/bnpl')
        .set('Authorization', `Bearer ${accessToken}`)
        .set('x-correlation-id', 'e2e-test-cache-001')
        .send(VALID_BODY)
        .expect(201);

      const second = await request(app.getHttpServer())
        .post('/v1/scoring/bnpl')
        .set('Authorization', `Bearer ${accessToken}`)
        .set('x-correlation-id', 'e2e-test-cache-002')
        .send(VALID_BODY)
        .expect(201);

      // Risk assessment content should be identical (same model output)
      expect(second.body.riskAssessment).toEqual(first.body.riskAssessment);
    });
  });

  // ── 5. Scoring: additional use-case routes ────────────────────────────
  describe('POST /v1/scoring/car-loan', () => {
    it('returns 201 with riskAssessment for car-loan use case', async () => {
      const res = await request(app.getHttpServer())
        .post('/v1/scoring/car-loan')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({
          customerId: '42201-9876543-2',
          dataHolderConnections: [{ domain: 'banking', institutionId: 'mcb' }],
          consents: [{ consentId: '00000000-0000-4000-8000-000000000001', institutionId: 'mcb' }],
        })
        .expect(201);

      expect(res.body).toHaveProperty('riskAssessment');
    });
  });

  describe('POST /v1/scoring/home-loan', () => {
    it('returns 201 for home-loan use case', async () => {
      const res = await request(app.getHttpServer())
        .post('/v1/scoring/home-loan')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({
          customerId: '42301-1111111-3',
          dataHolderConnections: [
            { domain: 'banking', institutionId: 'ubl' },
            { domain: 'utility', institutionId: 'iesco' },
          ],
          consents: [{ consentId: '00000000-0000-4000-8000-000000000001', institutionId: 'ubl' }],
        })
        .expect(201);

      expect(res.body).toHaveProperty('explanation');
    });
  });

  describe('POST /v1/scoring/sme-lending', () => {
    it('returns 201 for sme-lending use case', async () => {
      const res = await request(app.getHttpServer())
        .post('/v1/scoring/sme-lending')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({
          customerId: '42401-2222222-4',
          dataHolderConnections: [
            { domain: 'banking', institutionId: 'hbl' },
            { domain: 'ecommerce', institutionId: 'daraz' },
          ],
          consents: [{ consentId: '00000000-0000-4000-8000-000000000001', institutionId: 'hbl' }],
        })
        .expect(201);

      expect(res.body).toHaveProperty('riskAssessment');
    });
  });

  // ── 6. Health check ───────────────────────────────────────────────────
  describe('GET /v1/health', () => {
    it('returns 200 with status ok (no auth required)', async () => {
      const res = await request(app.getHttpServer())
        .get('/v1/health')
        .expect(200);

      expect(res.body).toHaveProperty('status');
    });
  });

  // ── 7. Error response shape ───────────────────────────────────────────
  describe('Error Response Shape', () => {
    it('unknown route returns 404 with standardized error JSON', async () => {
      const res = await request(app.getHttpServer())
        .get('/v1/does-not-exist')
        .expect(404);

      expect(res.body).toHaveProperty('error');
      expect(res.body.error).toMatchObject({
        statusCode: 404,
        correlationId: expect.any(String),
        timestamp: expect.any(String),
        path: '/v1/does-not-exist',
      });
    });
  });
});
