import { httpLogBodiesEnabled, httpLogMaxBodyChars, redactValue } from './config.js';

export function redactObject(value: unknown, depth = 0): unknown {
  if (depth > 12) return '[MaxDepth]';
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) {
    return value.map((v) => redactObject(v, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (redactValue(k) && typeof v === 'string') {
        out[k] = v.length > 0 ? '[REDACTED]' : v;
      } else {
        out[k] = redactObject(v, depth + 1);
      }
    }
    return out;
  }
  return value;
}

export function formatBodyForLog(value: unknown): string {
  if (value === undefined) return '(none)';
  if (!httpLogBodiesEnabled()) return '[omitted: HTTP_LOG_BODIES=false]';
  return stringifyForLog(value);
}

function stringifyForLog(value: unknown): string {
  try {
    const safe = redactObject(value);
    let text = JSON.stringify(safe, null, 2);
    const max = httpLogMaxBodyChars();
    if (text.length > max) {
      text = `${text.slice(0, max)}\n… [truncated ${text.length - max} chars]`;
    }
    return text;
  } catch {
    return String(value);
  }
}

export function formatHeadersForLog(
  headers: Record<string, unknown> | undefined,
): string {
  if (!headers) return '(none)';
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers)) {
    const key = k.toLowerCase();
    if (key === 'authorization' || key === 'cookie') {
      out[k] = '[REDACTED]';
    } else {
      out[k] = Array.isArray(v) ? v.join(', ') : String(v);
    }
  }
  // Headers (already redacted above) stay visible even when bodies are off.
  return stringifyForLog(out);
}
