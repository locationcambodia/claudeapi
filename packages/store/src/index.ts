import { type Store } from './types';

export * from './types';
export { computeCostUsd, DEFAULT_PRICING } from './pricing';
export type { PricingRow } from './pricing';

export interface StoreConfig {
  driver: 'memory' | 'postgres';
  databaseUrl?: string;
}

// Async so the pg driver (postgres + drizzle) is only imported when used.
export async function createStore(opts: StoreConfig): Promise<Store> {
  if (opts.driver === 'postgres') {
    if (!opts.databaseUrl) throw new Error('DATABASE_URL required for postgres store driver');
    const { createPgStore } = await import('./pg/store');
    return createPgStore(opts.databaseUrl);
  }
  const { createMemoryStore } = await import('./memory-store');
  return createMemoryStore();
}
