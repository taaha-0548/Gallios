import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { createHash } from 'crypto';
import Redis from 'ioredis';
import type { AggregatedData, UseCaseKey } from '@gallio/connector-contracts';
import { getVariants } from '@gallio/use-case-config';

@Injectable()
export class ScoreCacheService implements OnModuleDestroy {
  private redis: Redis | null = null;
  private readonly ttl = Number(process.env.SCORE_CACHE_TTL_SECONDS ?? 86400);

  constructor() {
    const url = process.env.REDIS_URL;
    if (url) {
      this.redis = new Redis(url, { maxRetriesPerRequest: 1 });
    }
  }

  async onModuleDestroy() {
    await this.redis?.quit();
  }

  hash(useCase: UseCaseKey, aggregatedData: AggregatedData): string {
    const variants = getVariants(useCase);
    const cleanedData = this.stripTransient(aggregatedData);
    const payload = {
      use_case: useCase,
      rules_variant: variants.rules_variant,
      model_variant: variants.model_variant,
      // ai-core's SCORING_ENGINE (ml | rules | shadow): flipping it must not serve the other engine's cached scores.
      scoring_engine: process.env.SCORING_ENGINE ?? 'ml',
      aggregatedData: this.canonicalize(cleanedData),
    };
    const canonical = JSON.stringify(payload);
    return createHash('sha256').update(canonical).digest('hex');
  }

  private stripTransient(obj: unknown): unknown {
    if (Array.isArray(obj)) {
      return obj.map((v) => this.stripTransient(v));
    }
    if (obj && typeof obj === 'object') {
      const src = obj as Record<string, unknown>;
      const out: Record<string, unknown> = {};
      for (const k of Object.keys(src)) {
        if (k === 'correlationId' || k === 'fetchedAt' || k === 'timestamp') {
          continue;
        }
        out[k] = this.stripTransient(src[k]);
      }
      return out;
    }
    return obj;
  }

  async get(
    keyHash: string,
  ): Promise<{ riskAssessment: Record<string, unknown>; explanation: string; reason: string } | null> {
    if (!this.redis) return null;
    try {
      const raw = await this.redis.get(`score_cache:${keyHash}`);
      return raw ? JSON.parse(raw) : null;
    } catch {
      if (process.env.REDIS_UNAVAILABLE_BEHAVIOR === 'fail') {
        throw new Error('REDIS_UNAVAILABLE');
      }
      return null;
    }
  }

  async set(
    keyHash: string,
    value: {
      riskAssessment: Record<string, unknown>;
      explanation: string;
      reason: string;
    },
  ) {
    if (!this.redis) return;
    // The rules scored only because the model errored (a missing file, a library fault): that is temporary, so do not
    // pin it for the cache's lifetime. (A fallback for an out-of-range input or a disagreement is deterministic and is cached.)
    const ra = value.riskAssessment as { scoringEngine?: unknown; engineNote?: unknown };
    if (ra?.scoringEngine === 'rules_fallback' && String(ra.engineNote ?? '').startsWith('ml_error')) return;
    try {
      await this.redis.set(
        `score_cache:${keyHash}`,
        JSON.stringify(value),
        'EX',
        this.ttl,
      );
    } catch {
      if (process.env.REDIS_UNAVAILABLE_BEHAVIOR === 'fail') {
        throw new Error('REDIS_UNAVAILABLE');
      }
    }
  }

  private canonicalize(value: unknown): unknown {
    if (Array.isArray(value)) {
      return value.map((v) => this.canonicalize(v));
    }
    if (value && typeof value === 'object') {
      const obj = value as Record<string, unknown>;
      const keys = Object.keys(obj).sort();
      const out: Record<string, unknown> = {};
      for (const k of keys) {
        out[k] = this.canonicalize(obj[k]);
      }
      return out;
    }
    return value;
  }
}
