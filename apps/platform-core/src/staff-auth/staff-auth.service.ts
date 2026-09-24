import { Injectable, UnauthorizedException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { JwtService } from '@nestjs/jwt';
import { StaffUserEntity } from './staff-user.entity';
import { verifyPassword } from './password.util';
import { STAFF_JWT_TTL_SECONDS, resolveStaffJwtSecret } from './staff-auth.constants';

export interface StaffIdentity {
  id: string;
  displayName: string;
  role: 'underwriter' | 'ops_admin';
}

@Injectable()
export class StaffAuthService {
  constructor(
    @InjectRepository(StaffUserEntity)
    private readonly staffUsers: Repository<StaffUserEntity>,
    private readonly jwt: JwtService,
  ) {}

  async login(
    email: string,
    password: string,
  ): Promise<{ accessToken: string; expiresIn: number; staff: StaffIdentity }> {
    const user = await this.staffUsers.findOne({ where: { email } });
    if (!user) {
      throw new UnauthorizedException({ code: 'INVALID_CREDENTIALS', message: 'Invalid email or password' });
    }
    const ok = await verifyPassword(password, user.passwordHash);
    if (!ok) {
      throw new UnauthorizedException({ code: 'INVALID_CREDENTIALS', message: 'Invalid email or password' });
    }

    user.lastLoginAt = new Date();
    await this.staffUsers.save(user);

    const staff: StaffIdentity = { id: user.id, displayName: user.displayName, role: user.role };
    const accessToken = this.jwt.sign(
      { sub: staff.id, role: staff.role, displayName: staff.displayName },
      { secret: resolveStaffJwtSecret(), expiresIn: STAFF_JWT_TTL_SECONDS },
    );

    return { accessToken, expiresIn: STAFF_JWT_TTL_SECONDS, staff };
  }

  decode(token: string): StaffIdentity {
    const payload = this.jwt.verify<{ sub: string; role: 'underwriter' | 'ops_admin'; displayName: string }>(
      token,
      { secret: resolveStaffJwtSecret() },
    );
    return { id: payload.sub, displayName: payload.displayName, role: payload.role };
  }
}
