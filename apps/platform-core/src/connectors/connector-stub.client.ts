import { Injectable, Logger } from '@nestjs/common';
import type {
  ConnectorFetchRequest,
  NormalizedFragment,
} from '@gallio/connector-contracts';
import { logOutboundExchange } from '@gallio/http-logging';
import { serviceUrl } from '../common/service-url';

@Injectable()
export class ConnectorStubHttpClient {
  private readonly logger = new Logger(ConnectorStubHttpClient.name);
  private baseUrl = serviceUrl(process.env, 'CONNECTOR_STUB_BASE_URL', 'CONNECTOR_STUB_HOSTPORT', 'http://localhost:8080')!;

  async fetch(
    req: ConnectorFetchRequest,
    signal?: AbortSignal,
  ): Promise<NormalizedFragment | null> {
    const url = `${this.baseUrl}/v1/fetch`;
    const started = Date.now();
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(req),
        signal,
      });
      let text = '';
      if (typeof (res as { text?: () => Promise<string> }).text === 'function') {
        text = await res.text();
      } else if (typeof (res as { json?: () => Promise<unknown> }).json === 'function') {
        const jsonVal = await res.json();
        text = typeof jsonVal === 'string' ? jsonVal : JSON.stringify(jsonVal);
      }
      let responseBody: unknown = null;
      try {
        responseBody = text ? JSON.parse(text) : null;
      } catch {
        responseBody = text;
      }
      logOutboundExchange(this.logger, {
        hop: 'Connector POST /v1/fetch',
        method: 'POST',
        url,
        correlationId: req.correlationId,
        requestBody: req,
        responseStatus: res.status,
        responseBody,
        durationMs: Date.now() - started,
      });
      if (!res.ok) return null;
      return responseBody as NormalizedFragment;
    } catch (err: unknown) {
      logOutboundExchange(this.logger, {
        hop: 'Connector POST /v1/fetch',
        method: 'POST',
        url,
        correlationId: req.correlationId,
        requestBody: req,
        durationMs: Date.now() - started,
        error: err instanceof Error ? err.message : String(err),
      });
      return null;
    }
  }
}
