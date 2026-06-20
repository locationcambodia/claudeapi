// One port for everything that was Redis in the original: rate limiting,
// idempotency replay, per-thread mutex, and the daily cost counter. Two drivers
// implement it (memory + redis) so the app never touches Redis directly.

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetInSeconds: number;
}

export interface IdempotencyRecord {
  bodyHash: string;
  response: unknown;
}

export interface CachePort {
  rateLimit(key: string, limit: number, windowSeconds: number): Promise<RateLimitResult>;
  idempotencyGet(key: string): Promise<IdempotencyRecord | null>;
  idempotencySet(key: string, rec: IdempotencyRecord, ttlSeconds: number): Promise<void>;
  /** Acquire a non-blocking lock; throws `lock_unavailable:<key>` if held. */
  withLock<T>(key: string, fn: () => Promise<T>, ttlSeconds?: number): Promise<T>;
  incrDailyCost(clientId: string, costUsd: number): Promise<number>;
  getDailyCost(clientId: string): Promise<number>;
  close(): Promise<void>;
}

export function dayKey(): string {
  return new Date().toISOString().slice(0, 10);
}
