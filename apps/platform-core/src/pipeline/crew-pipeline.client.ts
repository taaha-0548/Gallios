import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import type {
  DataHolderConnection,
  ScoringConsentRef,
  UseCaseKey,
} from '@gallio/connector-contracts';
import type { ApplicationData } from '../aggregation/aggregation.service';
import { INTERNAL_TOKEN_HEADER, pipelineInternalToken } from './internal-token.guard';

export type PipelineStatus = 'completed' | 'manual_review' | 'halted' | 'failed';

export interface PipelineComplianceFlag {
  code: string;
  category: string;
  severity: 'info' | 'review' | 'hard_stop';
  detail: string;
}

export interface PipelineStepRecord {
  step: string;
  status: string;
  attempts: number;
  latency_ms: number;
  error?: string | null;
  audit_row_hash?: string | null;
}

/** Mirrors pipeline-crew `PipelineResult` (apps/pipeline-crew/app/schemas.py). */
export interface PipelineResult {
  application_id: string;
  trace_id: string | null;
  status: PipelineStatus;
  use_case: UseCaseKey;
  riskAssessment: Record<string, unknown> | null;
  explanation: string | null;
  reason: string | null;
  halt_code: string | null;
  halt_message: string | null;
  manual_review_reasons: string[];
  data_quality_score: number | null;
  compliance_flags: PipelineComplianceFlag[];
  feature_schema_version: string | null;
  steps: PipelineStepRecord[];
  audit_head_hash: string | null;
  duration_ms: number;
}

export interface PipelineRunInput {
  applicationId: string;
  useCase: UseCaseKey;
  customerId: string;
  connections: DataHolderConnection[];
  consents?: ScoringConsentRef[];
  applicationData?: ApplicationData;
}

export function pipelineMode(): 'crew' | 'legacy' {
  return (process.env.PIPELINE_MODE ?? 'legacy').toLowerCase() === 'crew' ? 'crew' : 'legacy';
}

/** HTTP client for pipeline-crew (CrewAI Flow agents). */
@Injectable()
export class CrewPipelineClient {
  private readonly logger = new Logger(CrewPipelineClient.name);
  private readonly baseUrl = process.env.PIPELINE_CREW_URL ?? 'http://localhost:8100';
  private readonly timeoutMs = Number(process.env.PIPELINE_CREW_TIMEOUT_MS ?? 25000);

  async run(input: PipelineRunInput): Promise<PipelineResult> {
    const body = {
      application_id: input.applicationId,
      use_case: input.useCase,
      customer_id: input.customerId,
      connections: input.connections.map((c) => ({ domain: c.domain, institutionId: c.institutionId })),
      consents: input.consents ?? [],
      application_data: input.applicationData ?? {},
    };
    // fetch is auto-instrumented (undici): the W3C traceparent header is
    // injected here, so pipeline-crew joins this request's trace.
    const res = await this.request('POST', '/internal/pipeline/run', body);
    return res as PipelineResult;
  }

  get(path: string): Promise<unknown> {
    return this.request('GET', path);
  }

  post(path: string, body?: unknown): Promise<unknown> {
    return this.request('POST', path, body);
  }

  private async request(method: 'GET' | 'POST', path: string, body?: unknown): Promise<unknown> {
    const token = pipelineInternalToken();
    if (!token) {
      throw new ServiceUnavailableException({
        code: 'PIPELINE_NOT_CONFIGURED',
        message: 'PIPELINE_INTERNAL_TOKEN is not set',
      });
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    const started = Date.now();
    try {
      const res = await fetch(`${this.baseUrl}${path}`, {
        method,
        headers: { 'content-type': 'application/json', [INTERNAL_TOKEN_HEADER]: token },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
      });
      const text = await res.text();
      if (res.status === 404) return null;
      if (!res.ok) {
        // Log status only - pipeline errors never echo payloads.
        this.logger.warn(`pipeline-crew ${method} ${path} → HTTP ${res.status} (${Date.now() - started}ms)`);
        throw new ServiceUnavailableException({
          code: 'PIPELINE_UNAVAILABLE',
          message: `Scoring pipeline returned HTTP ${res.status}`,
        });
      }
      return text ? JSON.parse(text) : null;
    } catch (err) {
      if (err instanceof ServiceUnavailableException) throw err;
      const reason = err instanceof Error ? err.name : 'Error';
      this.logger.warn(`pipeline-crew ${method} ${path} failed: ${reason} (${Date.now() - started}ms)`);
      throw new ServiceUnavailableException({
        code: 'PIPELINE_UNAVAILABLE',
        message: 'Scoring pipeline unavailable',
      });
    } finally {
      clearTimeout(timer);
    }
  }
}
