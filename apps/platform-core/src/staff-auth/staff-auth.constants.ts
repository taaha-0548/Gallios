export const DEFAULT_STAFF_JWT_SECRET = 'change-me-staff-jwt-local-only';
export const STAFF_JWT_TTL_SECONDS = 28800; // 8h shift

export function resolveStaffJwtSecret(): string {
  return process.env.STAFF_JWT_SECRET?.trim() || DEFAULT_STAFF_JWT_SECRET;
}
