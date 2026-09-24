import { Logger } from '@nestjs/common';
import { formatBodyForLog } from './format.js';
import { isHttpLogEnabled } from './config.js';

export interface OutboundLogMeta {
  hop: string;
  method: string;
  url: string;
  correlationId?: string;
  requestBody?: unknown;
  responseStatus?: number;
  responseBody?: unknown;
  durationMs: number;
  error?: string;
}

export function logOutboundExchange(logger: Logger, meta: OutboundLogMeta): void {
  if (!isHttpLogEnabled()) return;

  const service = process.env.HTTP_LOG_SERVICE_NAME ?? 'api';
  const corr = meta.correlationId ? ` correlationId=${meta.correlationId}` : '';
  const head = `[${service} OUT] ${meta.hop} ${meta.method} ${meta.url}${corr} (${meta.durationMs}ms)`;

  if (meta.error) {
    logger.warn(
      `${head}\n  request: ${formatBodyForLog(meta.requestBody)}\n  error: ${meta.error}`,
    );
    return;
  }

  logger.log(
    `${head} → HTTP ${meta.responseStatus ?? '?'}\n` +
      `  request: ${formatBodyForLog(meta.requestBody)}\n` +
      `  response: ${formatBodyForLog(meta.responseBody)}`,
  );
}
