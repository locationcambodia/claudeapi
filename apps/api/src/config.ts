// Single env-driven config. Storage/cache drivers are chosen by the *presence*
// of DATABASE_URL / REDIS_URL, so the default path needs no external services.

import 'dotenv/config';
import { ALL_PROVIDERS, type ProviderId } from '@claudeapi/wrappers';

const int = (v: string | undefined, d: number): number => {
  const n = parseInt(v ?? '', 10);
  return Number.isFinite(n) ? n : d;
};
const num = (v: string | undefined, d: number): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
};

const models: Record<ProviderId, string> = {
  openai: process.env.OPENAI_MODEL ?? 'gpt-4o',
  anthropic: process.env.ANTHROPIC_MODEL ?? 'claude-opus-4-8',
  google: process.env.GOOGLE_MODEL ?? 'gemini-2.0-flash',
  mistral: process.env.MISTRAL_MODEL ?? 'mistral-large-latest',
  xai: process.env.XAI_MODEL ?? 'grok-2-latest',
};

const enabled = (
  process.env.PROVIDERS ? process.env.PROVIDERS.split(',').map((s) => s.trim()) : ALL_PROVIDERS
).filter((p): p is ProviderId => (ALL_PROVIDERS as string[]).includes(p));

export const config = {
  port: int(process.env.PORT, 3000),
  nodeEnv: process.env.NODE_ENV ?? 'development',
  storeDriver: (process.env.DATABASE_URL ? 'postgres' : 'memory') as 'postgres' | 'memory',
  cacheDriver: (process.env.REDIS_URL ? 'redis' : 'memory') as 'redis' | 'memory',
  databaseUrl: process.env.DATABASE_URL,
  redisUrl: process.env.REDIS_URL,
  providerTimeoutMs: int(process.env.PROVIDER_TIMEOUT_MS, 25_000),
  memoryTokenBudget: int(process.env.MEMORY_TOKEN_BUDGET, 8000),
  maxMemoryTurns: int(process.env.MAX_MEMORY_TURNS, 20),
  rateLimitPerMin: int(process.env.RATE_LIMIT_PER_MIN, 60),
  rateLimitWindowSeconds: int(process.env.RATE_LIMIT_WINDOW_SECONDS, 60),
  idempotencyTtlSeconds: int(process.env.IDEMPOTENCY_TTL_SECONDS, 300),
  dailyCostCapUsd: num(process.env.DAILY_COST_CAP_USD, 10),
  primaryMemoryProvider: (process.env.PRIMARY_MEMORY_PROVIDER ?? 'anthropic') as ProviderId,
  providers: {
    enabled: enabled.length ? enabled : ALL_PROVIDERS,
    models,
    keys: {
      openai: process.env.OPENAI_API_KEY,
      anthropic: process.env.ANTHROPIC_API_KEY,
      google: process.env.GOOGLE_API_KEY,
      mistral: process.env.MISTRAL_API_KEY,
      xai: process.env.XAI_API_KEY,
    } as Record<ProviderId, string | undefined>,
  },
};

export type AppConfig = typeof config;
