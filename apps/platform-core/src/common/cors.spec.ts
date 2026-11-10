import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { configureCors } from './cors';

async function appWith(allowedOrigins: string | undefined): Promise<INestApplication> {
  const moduleRef = await Test.createTestingModule({}).compile();
  const app = moduleRef.createNestApplication();
  configureCors(app, allowedOrigins);
  await app.init();
  return app;
}

const allowOrigin = (res: request.Response) => res.headers['access-control-allow-origin'];

describe('browser access (CORS)', () => {
  it('gives no site browser access when no list is configured', async () => {
    for (const unset of [undefined, '', '  ,  ']) {
      const app = await appWith(unset);
      const res = await request(app.getHttpServer()).options('/v1/health').set('Origin', 'https://evil.example').set('Access-Control-Request-Method', 'GET');
      expect(allowOrigin(res)).toBeUndefined();
      await app.close();
    }
  });

  it('gives browser access to the sites on the list and to no other site', async () => {
    const app = await appWith(' http://localhost:3030 , https://app.example.com ');
    const server = app.getHttpServer();
    const preflight = (origin: string) =>
      request(server).options('/v1/health').set('Origin', origin).set('Access-Control-Request-Method', 'GET');

    expect(allowOrigin(await preflight('http://localhost:3030'))).toBe('http://localhost:3030');
    expect(allowOrigin(await preflight('https://app.example.com'))).toBe('https://app.example.com');
    expect(allowOrigin(await preflight('https://evil.example'))).toBeUndefined();
    expect(allowOrigin(await request(server).get('/v1/health').set('Origin', 'https://evil.example'))).toBeUndefined();
    await app.close();
  });
});
