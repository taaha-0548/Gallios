import { BadRequestException } from '@nestjs/common';
import { isEmail } from 'class-validator';

/** A validated sign-up: the name and email are trimmed, and the email is lower-cased so it compares case-insensitively. */
export type SignUpInput = { name: string; email: string; password: string };

export const NAME_MAX_LENGTH = 120;
export const EMAIL_MAX_LENGTH = 255;
export const PASSWORD_MIN_LENGTH = 10;
/** bcrypt ignores everything past 72 bytes, so a longer password would be silently cut short. */
export const PASSWORD_MAX_BYTES = 72;

/**
 * Checks a sign-up body by hand rather than with the global ValidationPipe, so a failure carries the stable
 * VALIDATION_FAILED code and one message per wrong field, each starting with the field's name.
 */
export function parseSignUp(body: unknown): SignUpInput {
  const raw = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>;
  const problems: string[] = [];

  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  if (typeof raw.name !== 'string' || name.length === 0) problems.push('name must be a non-empty string');
  else if (name.length > NAME_MAX_LENGTH) problems.push(`name must be at most ${NAME_MAX_LENGTH} characters`);

  const email = typeof raw.email === 'string' ? raw.email.trim() : '';
  if (typeof raw.email !== 'string' || !isEmail(email) || email.length > EMAIL_MAX_LENGTH) {
    problems.push('email must be a valid email address');
  }

  const password = raw.password;
  if (typeof password !== 'string') problems.push('password must be a string');
  else if (password.length < PASSWORD_MIN_LENGTH) problems.push(`password must be at least ${PASSWORD_MIN_LENGTH} characters`);
  else if (Buffer.byteLength(password) > PASSWORD_MAX_BYTES) problems.push(`password must be at most ${PASSWORD_MAX_BYTES} bytes`);

  if (problems.length > 0) throw new BadRequestException({ code: 'VALIDATION_FAILED', message: problems });
  return { name, email: email.toLowerCase(), password: password as string };
}
