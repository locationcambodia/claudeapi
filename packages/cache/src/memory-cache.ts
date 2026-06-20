// In-process implementation. Default driver — zero external services, no Docker.
// Single-instance only; use the Redis driver to share state across instances.

import { type CachePort, type IdempotencyRecord, dayKey } from './types';

export function createMemoryCache(): CachePort {
  const rl = new Map<string, { count: number; resetAt: number }>();
  const idem = new Map<string, { rec: IdempotencyRecord; expiresAt: number }>();
  const locks = new Set<string>();
  const cost = new Map<string, number>(); // `${clientId}:${day}` -> usd

  return {
    async rateLimit(key, limit, windowSeconds) {
      const now = Date.now();
      const k = `rl:${key}`;
      let e = rl.get(k);
      if (!e || e.resetAt <= now) {
        e = { count: 0, resetAt: now + windowSeconds * 1000 };
        rl.set(k, e);
      }
      e.count++;
      return {
        allowed: e.count <= limit,
        remaining: Math.max(0, limit - e.count),
        resetInSeconds: Math.max(0, Math.ceil((e.resetAt - now) / 1000)),
      };
    },

    async idempotencyGet(key) {
      const e = idem.get(key);
      if (!e) return null;
      if (e.expiresAt <= Date.now()) {
        idem.delete(key);
        return null;
      }
      return e.rec;
    },

    async idempotencySet(key, rec, ttlSeconds) {
      idem.set(key, { rec, expiresAt: Date.now() + ttlSeconds * 1000 });
    },

    async withLock(key, fn, ttlSeconds = 30) {
      const k = `lock:${key}`;
      if (locks.has(k)) throw new Error(`lock_unavailable:${key}`);
      locks.add(k);
      const timer = setTimeout(() => locks.delete(k), ttlSeconds * 1000);
      try {
        return await fn();
      } finally {
        clearTimeout(timer);
        locks.delete(k);
      }
    },

    async incrDailyCost(clientId, costUsd) {
      const k = `${clientId}:${dayKey()}`;
      const v = (cost.get(k) ?? 0) + costUsd;
      cost.set(k, v);
      return v;
    },

    async getDailyCost(clientId) {
      return cost.get(`${clientId}:${dayKey()}`) ?? 0;
    },

    async close() {},
  };
}
