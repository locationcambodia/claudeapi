import { type CachePort } from './types';

export * from './types';

export interface CacheConfig {
  driver: 'memory' | 'redis';
  redisUrl?: string;
}

// Async so the redis driver (and ioredis) is only imported when actually used.
export async function createCache(opts: CacheConfig): Promise<CachePort> {
  if (opts.driver === 'redis') {
    if (!opts.redisUrl) throw new Error('REDIS_URL required for redis cache driver');
    const { createRedisCache } = await import('./redis-cache');
    return createRedisCache(opts.redisUrl);
  }
  const { createMemoryCache } = await import('./memory-cache');
  return createMemoryCache();
}
