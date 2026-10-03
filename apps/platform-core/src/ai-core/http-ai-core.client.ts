import {
  Injectable,
  ServiceUnavailableException,
  Logger,
} from '@nestjs/common';
import type {
  AggregatedData,
  PublicScoreResponse,
  UseCaseKey,
} from '@gallio/connector-contracts';
import { logOutboundExchange } from '@gallio/http-logging';
import { serviceUrl } from '../common/service-url';

export interface AiCoreClientInterface {
  score(
    useCase: UseCaseKey,
    aggregatedData: AggregatedData,
  ): Promise<Omit<PublicScoreResponse, 'correlationId'>>;
}

@Injectable()
export class HttpAiCoreClient implements AiCoreClientInterface {
  private readonly logger = new Logger(HttpAiCoreClient.name);
  private baseUrl = serviceUrl(process.env, 'AI_CORE_URL', 'AI_CORE_HOSTPORT', 'http://localhost:8000')!;

  async score(
    useCase: UseCaseKey,
    aggregatedData: AggregatedData,
  ): Promise<Omit<PublicScoreResponse, 'correlationId'>> {
    const correlationId = aggregatedData.correlationId;
    const body = {
      correlationId,
      use_case: useCase,
      aggregatedData,
    };

    const maxRetries = 1;
    let lastError: Error | null = null;

    const url = `${this.baseUrl}/internal/score`;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      const controller = new AbortController();
      const timeoutMs = 12000;
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      const started = Date.now();

      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal: controller.signal,
        });

        clearTimeout(timer);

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

        if (!res.ok) {
          logOutboundExchange(this.logger, {
            hop: `AI Core POST /internal/score (attempt ${attempt + 1})`,
            method: 'POST',
            url,
            correlationId,
            requestBody: body,
            responseStatus: res.status,
            responseBody,
            durationMs: Date.now() - started,
          });
          throw new Error(`AI Core returned HTTP ${res.status}`);
        }

        const data = responseBody as {
          riskAssessment: Record<string, unknown>;
          explanation: string;
          reason: string;
        };

        logOutboundExchange(this.logger, {
          hop: 'AI Core POST /internal/score',
          method: 'POST',
          url,
          correlationId,
          requestBody: body,
          responseStatus: res.status,
          responseBody: data,
          durationMs: Date.now() - started,
        });

        return {
          riskAssessment: data.riskAssessment ?? {},
          explanation: data.explanation ?? '',
          reason: data.reason ?? 'model_assessment',
        };
      } catch (err: unknown) {
        clearTimeout(timer);
        lastError = err instanceof Error ? err : new Error(String(err));
        if (!(err instanceof Error && err.message.startsWith('AI Core returned HTTP'))) {
          logOutboundExchange(this.logger, {
            hop: `AI Core POST /internal/score (attempt ${attempt + 1})`,
            method: 'POST',
            url,
            correlationId,
            requestBody: body,
            durationMs: Date.now() - started,
            error: lastError.message,
          });
        }
        this.logger.warn(
          `AI Core call failed (attempt ${attempt + 1}/${maxRetries + 1}): ${lastError.message}`,
        );
      }
    }

    throw new ServiceUnavailableException(
      `AI Core service unavailable: ${lastError?.message}`,
    );
  }
}
