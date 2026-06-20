// Auth + rate-limit middleware. Auth is an O(1) indexed lookup on sha256(key)
// (the APICODEX approach — fine because keys are high-entropy, not passwords).

import type { Context, MiddlewareHandler, Next } from 'hono';
import { createHash } from 'node:crypto';
import type { Store } from '@claudeapi/store';
import type { CachePort } from '@claudeapi/cache';
import type { AppConfig } from './config';
import { log } from './logger';

export interface AuthCtx {
  clientId: string;
  plan: string;
  rateLimitPerMin: number;
  dailyCostCapUsd: number;
}

declare module 'hono' {
  interface ContextVariableMap {
    auth: AuthCtx;
  }
}

export const sha256 = (s: string): string => createHash('sha256').update(s).digest('hex');

export function createAuth(deps: { store: Store; cache: CachePort; config: AppConfig }) {
  const authMiddleware: MiddlewareHandler = async (c: Context, next: Next) => {
    const header = c.req.header('authorization') ?? '';
    const m = header.match(/^Bearer\s+(.+)$/i);
    if (!m) return c.json({ error: 'missing_authorization' }, 401);
    const apiKey = m[1]!.trim();
    if (!apiKey.startsWith('sk-')) return c.json({ error: 'invalid_key_format' }, 401);

    const client = await deps.store.getClientByApiKeyHash(sha256(apiKey));
    if (!client) return c.json({ error: 'invalid_api_key' }, 401);

    c.set('auth', {
      clientId: client.id,
      plan: client.plan,
      rateLimitPerMin: client.rateLimitPerMin,
      dailyCostCapUsd: client.dailyCostCapUsd,
    });
    await next();
  };

  const rateLimitMiddleware: MiddlewareHandler = async (c: Context, next: Next) => {
    const auth = c.get('auth');
    const r = await deps.cache.rateLimit(`client:${auth.clientId}`, auth.rateLimitPerMin, deps.config.rateLimitWindowSeconds);
    c.header('x-ratelimit-limit', String(auth.rateLimitPerMin));
    c.header('x-ratelimit-remaining', String(r.remaining));
    c.header('x-ratelimit-reset', String(r.resetInSeconds));
    if (!r.allowed) {
      log.warn('rate_limited', { clientId: auth.clientId });
      return c.json({ error: 'rate_limited', reset_in_seconds: r.resetInSeconds }, 429);
    }
    await next();
  };

  return { authMiddleware, rateLimitMiddleware };
}
