/**
 * A service's address from the environment: the full URL if one is set, otherwise a "host:port" (what a hosted
 * platform hands out when one service references another), otherwise the fallback.
 */
export function serviceUrl(
  env: Record<string, string | undefined>,
  urlVar: string,
  hostPortVar: string,
  fallback?: string,
): string | undefined {
  const url = env[urlVar]?.trim();
  if (url) return url;
  const hostPort = env[hostPortVar]?.trim();
  if (hostPort) return /^https?:\/\//.test(hostPort) ? hostPort : `http://${hostPort}`;
  return fallback;
}
