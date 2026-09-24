import { UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { StaffAuthService } from './staff-auth.service';
import type { StaffUserEntity } from './staff-user.entity';
import { hashPassword } from './password.util';
import { resolveStaffJwtSecret } from './staff-auth.constants';

function memoryRepo() {
  const rows: StaffUserEntity[] = [];
  return {
    rows,
    findOne: async ({ where }: { where: Partial<StaffUserEntity> }) =>
      rows.find((r) => Object.entries(where).every(([k, v]) => (r as any)[k] === v)) ?? null,
    save: async (x: StaffUserEntity) => {
      const idx = rows.findIndex((r) => r.id === x.id);
      if (idx >= 0) rows[idx] = x;
      else rows.push(x);
      return x;
    },
  };
}

describe('StaffAuthService', () => {
  let repo: ReturnType<typeof memoryRepo>;
  let service: StaffAuthService;
  const jwt = new JwtService({ secret: 'unused-default-secret' });

  beforeEach(async () => {
    repo = memoryRepo();
    repo.rows.push({
      id: 'staff-1',
      email: 'aisha.k@gallio.dev',
      passwordHash: await hashPassword('dev-staff-password'),
      displayName: 'Aisha K.',
      role: 'underwriter',
      createdAt: new Date(),
      lastLoginAt: null,
    });
    service = new StaffAuthService(repo as any, jwt);
  });

  it('logs in with correct credentials and returns an accessToken + staff identity', async () => {
    const result = await service.login('aisha.k@gallio.dev', 'dev-staff-password');
    expect(result.expiresIn).toBe(28800);
    expect(result.staff).toEqual({ id: 'staff-1', displayName: 'Aisha K.', role: 'underwriter' });
    expect(typeof result.accessToken).toBe('string');
  });

  it('rejects an unknown email', async () => {
    await expect(service.login('nobody@gallio.dev', 'dev-staff-password')).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('rejects a wrong password', async () => {
    await expect(service.login('aisha.k@gallio.dev', 'wrong-password')).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('updates lastLoginAt on successful login', async () => {
    expect(repo.rows[0].lastLoginAt).toBeNull();
    await service.login('aisha.k@gallio.dev', 'dev-staff-password');
    expect(repo.rows[0].lastLoginAt).toBeInstanceOf(Date);
  });

  it('decodes a token issued by login back into the same staff identity', async () => {
    const { accessToken } = await service.login('aisha.k@gallio.dev', 'dev-staff-password');
    expect(service.decode(accessToken)).toEqual({
      id: 'staff-1',
      displayName: 'Aisha K.',
      role: 'underwriter',
    });
  });

  it('rejects a token signed with a different secret', () => {
    const foreignToken = jwt.sign(
      { sub: 'staff-1', role: 'underwriter', displayName: 'Aisha K.' },
      { secret: 'not-the-staff-secret' },
    );
    expect(() => service.decode(foreignToken)).toThrow();
  });

  it('sign/decode round-trip uses the resolved staff secret, not the default JwtService secret', async () => {
    const { accessToken } = await service.login('aisha.k@gallio.dev', 'dev-staff-password');
    const directVerify = jwt.verify(accessToken, { secret: resolveStaffJwtSecret() });
    expect(directVerify).toMatchObject({ sub: 'staff-1' });
  });
});
