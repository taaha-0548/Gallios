import { UnauthorizedException } from '@nestjs/common';
import { StaffAuthController } from './staff-auth.controller';
import type { StaffAuthService } from './staff-auth.service';

describe('StaffAuthController', () => {
  let controller: StaffAuthController;
  let staffAuth: { login: jest.Mock };

  beforeEach(() => {
    staffAuth = { login: jest.fn() };
    controller = new StaffAuthController(staffAuth as unknown as StaffAuthService);
  });

  it('delegates login to StaffAuthService.login with email and password', async () => {
    staffAuth.login.mockResolvedValue({
      accessToken: 'token-abc',
      expiresIn: 28800,
      staff: { id: 'staff-1', displayName: 'Aisha K.', role: 'underwriter' },
    });

    const result = await controller.login({ email: 'aisha.k@gallio.dev', password: 'dev-staff-password' });

    expect(staffAuth.login).toHaveBeenCalledWith('aisha.k@gallio.dev', 'dev-staff-password');
    expect(result.accessToken).toBe('token-abc');
  });

  it('throws UnauthorizedException when email is missing', async () => {
    await expect(controller.login({ password: 'x' })).rejects.toThrow(UnauthorizedException);
    expect(staffAuth.login).not.toHaveBeenCalled();
  });

  it('throws UnauthorizedException when password is missing', async () => {
    await expect(controller.login({ email: 'a@b.com' })).rejects.toThrow(UnauthorizedException);
    expect(staffAuth.login).not.toHaveBeenCalled();
  });

  it('me() returns req.staffUser as populated by the guard', () => {
    const req = { staffUser: { id: 'staff-1', displayName: 'Aisha K.', role: 'underwriter' } };
    expect(controller.me(req as any)).toEqual(req.staffUser);
  });
});
