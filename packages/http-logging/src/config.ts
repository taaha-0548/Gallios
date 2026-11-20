const SENSITIVE_KEYS = new Set([
  'clientsecret',
  'authorization',
  'accesstoken',
  'refreshtoken',
  'password',
  'apikey',
  'holder_api_key',
]);

export function isHttpLogEnabled(): boolean {
  const raw = process.env.HTTP_LOG_ENABLED;
  if (raw === undefined || raw === '') {
    return process.env.NODE_ENV !== 'production';
  }
  return raw === '1' || raw.toLowerCase() === 'true';
}

/**
 * Request/response bodies carry customer data (CNICs, balances). SPEC 5.2:
 * never log PII or raw payloads - set HTTP_LOG_BODIES=false (the Docker
 * stack does) to keep the method/path/status/latency lines without bodies.
 * Defaults to true so local debugging is unchanged.
 */
export function httpLogBodiesEnabled(): boolean {
  const raw = process.env.HTTP_LOG_BODIES;
  if (raw === undefined || raw === '') return true;
  return raw === '1' || raw.toLowerCase() === 'true';
}

export function httpLogMaxBodyChars(): number {
  const n = Number(process.env.HTTP_LOG_MAX_BODY_CHARS ?? 16384);
  return Number.isFinite(n) && n > 0 ? n : 16384;
}

export function shouldSkipHttpLogPath(path: string): boolean {
  const skip = process.env.HTTP_LOG_SKIP_PATHS ?? '/health,/v1/health';
  const logHealth = process.env.HTTP_LOG_HEALTH === 'true';
  if (logHealth) return false;
  return skip
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean)
    .some((p) => path === p || path.startsWith(`${p}?`));
}

export function redactValue(key: string): boolean {
  return SENSITIVE_KEYS.has(key.toLowerCase());
}
