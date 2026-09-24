import { Body, Controller, Get, HttpCode, Post, Req, UnauthorizedException, UseGuards } from '@nestjs/common';
import { ApiBody, ApiOperation, ApiProperty, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { StaffAuthService, StaffIdentity } from './staff-auth.service';
import { StaffJwtAuthGuard } from './staff-jwt-auth.guard';

class StaffLoginRequestSchema {
  @ApiProperty({ example: 'aisha.k@gallio.dev' })
  email!: string;

  @ApiProperty({ example: 'dev-staff-password' })
  password!: string;
}

class StaffLoginResponseSchema {
  @ApiProperty() accessToken!: string;
  @ApiProperty({ example: 28800 }) expiresIn!: number;
  @ApiProperty({ example: { id: 'uuid', displayName: 'Aisha K.', role: 'underwriter' } }) staff!: StaffIdentity;
}

@ApiTags('Staff Auth')
@Controller('v1/staff-auth')
export class StaffAuthController {
  constructor(private readonly staffAuth: StaffAuthService) {}

  @Post('login')
  @ApiOperation({ summary: 'Staff login', description: 'Issues an 8h staff JWT, sent back as x-staff-token on subsequent requests.' })
  @ApiBody({ type: StaffLoginRequestSchema })
  @ApiResponse({ status: 201, type: StaffLoginResponseSchema })
  @ApiResponse({ status: 401, description: 'Invalid email or password' })
  async login(@Body() body: { email?: string; password?: string }) {
    if (!body.email || !body.password) {
      throw new UnauthorizedException({ code: 'INVALID_CREDENTIALS', message: 'email and password are required' });
    }
    return this.staffAuth.login(body.email, body.password);
  }

  @Post('logout')
  @HttpCode(204)
  @ApiOperation({ summary: 'Staff logout', description: 'Stateless JWT — the client discards the token. No-op server-side.' })
  logout() {
    return;
  }

  @Get('me')
  @UseGuards(StaffJwtAuthGuard)
  @ApiOperation({ summary: 'Current staff identity', description: 'Decodes x-staff-token and returns the identity.' })
  me(@Req() req: Request & { staffUser: StaffIdentity }) {
    return req.staffUser;
  }
}
