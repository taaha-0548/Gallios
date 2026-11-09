import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';

const DEFAULT_SECRET = 'change-me-local-only';

function resolveJwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error(
      'JWT_SECRET is not set. Set a strong random secret before starting.',
    );
  }
  if (process.env.NODE_ENV === 'production' && secret === DEFAULT_SECRET) {
    throw new Error(
      'Refusing to start in production with the default JWT_SECRET. ' +
        'Set a strong random secret via JWT_SECRET.',
    );
  }
  return secret;
}

@Module({
  imports: [
    JwtModule.register({
      secret: resolveJwtSecret(),
      signOptions: { expiresIn: '1h' },
    }),
  ],
  exports: [JwtModule],
})
export class AuthModule {}
