import { createHash, timingSafeEqual } from 'node:crypto';

/**
 * Credentials secrets are generated or configured high-entropy values, not human passwords, so a fast hash is enough
 * and lets the check be constant-time. (Developer passwords use bcrypt, as staff passwords do.)
 */
export function hashSecret(secret: string): string {
  return createHash('sha256').update(secret).digest('hex');
}

/** Compares the hash of a presented secret to a stored hash. Both are 32 bytes, so the compare time never varies. */
export function secretMatchesHash(presented: string, storedHash: string): boolean {
  const a = Buffer.from(hashSecret(presented), 'hex');
  const b = Buffer.from(storedHash, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}
