// Redis implementation of CachePort. Loaded only when REDIS_URL is set, so the
// default memory path never requires ioredis to be importable.

import { Redis } from 'ioredis';
import { type CachePort, type IdempotencyRecord, dayKey } from './types';

export function createRedisCache(url: string): CachePort {
  const redis = new Redis(url, { maxRetriesPerRequest: 3 });

  return {
    async rateLimit(key, limit, windowSeconds) {
      const k = `rl:${key}`;
      const count = await redis.incr(k);
      if (count === 1) await redis.expire(k, windowSeconds);
      const ttl = await redis.ttl(k);
      return {
        allowed: count <= limit,
        remaining: Math.max(0, limit - count),
        resetInSeconds: ttl > 0 ? ttl : windowSeconds,
      };
    },

    async idempotencyGet(key) {
      const raw = await redis.get(`idem:${key}`);
      return raw ? (JSON.parse(raw) as IdempotencyRecord) : null;
    },

    async idempotencySet(key, rec, ttlSeconds) {
      await redis.set(`idem:${key}`, JSON.stringify(rec), 'EX', ttlSeconds);
    },

    async withLock(key, fn, ttlSeconds = 30) {
      const k = `lock:${key}`;
      const ok = await redis.set(k, '1', 'EX', ttlSeconds, 'NX');
      if (!ok) throw new Error(`lock_unavailable:${key}`);
      try {
        return await fn();
      } finally {
        await redis.del(k);
      }
    },

    async incrDailyCost(clientId, costUsd) {
      const k = `cost:${clientId}:${dayKey()}`;
      const v = await redis.incrbyfloat(k, costUsd);
      await redis.expire(k, 60 * 60 * 36); // 36h covers timezone edges
      return Number(v);
    },

    async getDailyCost(clientId) {
      const v = await redis.get(`cost:${clientId}:${dayKey()}`);
      return Number(v ?? 0);
    },

    async close() {
      await redis.quit();
    },
  };
}
