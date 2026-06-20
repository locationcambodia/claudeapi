// Server entry. This file is always the process entry (never imported), so it
// boots unconditionally — no fragile import.meta.main guard.

import { serve } from '@hono/node-server';
import { createHash } from 'node:crypto';
import { createStore } from '@claudeapi/store';
import { createCache } from '@claudeapi/cache';
import { createAdapters } from '@claudeapi/wrappers';
import { config } from './config';
import { createApp } from './app';
import { log } from './logger';

async function start(): Promise<void> {
  const store = await createStore({ driver: config.storeDriver, databaseUrl: config.databaseUrl });
  const cache = await createCache({ driver: config.cacheDriver, redisUrl: config.redisUrl });
  const adapters = createAdapters({
    enabled: config.providers.enabled,
    models: config.providers.models,
    keys: config.providers.keys,
  });
  await store.ready();

  // Zero-setup dev: in memory-store mode, seed a client so you can curl at once.
  if (config.storeDriver === 'memory') {
    const devKey = process.env.DEV_API_KEY ?? 'sk-dev-localkey';
    const hash = createHash('sha256').update(devKey).digest('hex');
    if (!(await store.getClientByApiKeyHash(hash))) {
      await store.createClient({ name: 'dev', apiKeyHash: hash, rateLimitPerMin: config.rateLimitPerMin, dailyCostCapUsd: config.dailyCostCapUsd });
    }
    log.warn('memory store active — seeded ephemeral dev client', { devKey });
  }

  const app = createApp({ store, cache, adapters, config });

  serve({ fetch: app.fetch, port: config.port }, (info) => {
    log.info('claudeapi listening', {
      port: info.port,
      store: config.storeDriver,
      cache: config.cacheDriver,
      liveProviders: Object.entries(config.providers.keys).filter(([, v]) => v).map(([k]) => k),
    });
  });

  const shutdown = async () => {
    await store.close();
    await cache.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

start().catch((e) => {
  log.error('startup_failed', { err: e instanceof Error ? e.message : String(e) });
  process.exit(1);
});
