// Hono app: POST /v1/ask, GET /v1/threads/:id, GET /healthz.
// Pipeline: auth -> rate limit -> idempotency -> cost cap -> resolve thread
// (locked) -> load memory -> fan out -> price -> persist (locked) -> meter -> bundle.
//
// `app` is created by a factory so it can be imported and exercised without a
// server (see smoke-test.ts). The boot entry lives in index.ts.

import { Hono } from 'hono';
import { randomUUID } from 'node:crypto';
import {
  computeCostUsd,
  type Store,
  type TurnResponseInput,
} from '@claudeapi/store';
import type { CachePort } from '@claudeapi/cache';
import { type ProviderAdapter, type ProviderId, type ProviderResponse } from '@claudeapi/wrappers';
import type { AppConfig } from './config';
import { createAuth, sha256 } from './auth';
import { buildSharedMemory, memoryToPrompt } from './memory';
import { fanout } from './fanout';
import { buildResponse } from './response';
import { log } from './logger';

export interface Deps {
  store: Store;
  cache: CachePort;
  adapters: Record<ProviderId, ProviderAdapter>;
  config: AppConfig;
}

interface AskBody {
  prompt?: string;
  thread_id?: string;
  memory_token_budget?: number;
  temperature?: number;
  max_tokens?: number;
  providers?: ProviderId[];
}

// Canonical answer stored for memory: prefer the configured primary provider,
// else the longest successful answer. Deliberate, not "whichever row sorts first".
function pickCanonical(responses: ProviderResponse[], primary: ProviderId): string | null {
  const ok = responses.filter((r) => !r.error && r.answer && r.answer.trim().length > 0);
  if (ok.length === 0) return null;
  const hit = ok.find((r) => r.provider === primary);
  if (hit) return hit.answer;
  return ok.reduce((a, b) => (b.answer.length > a.answer.length ? b : a)).answer;
}

export function createApp(deps: Deps) {
  const { store, cache, adapters, config } = deps;
  const app = new Hono();
  const { authMiddleware, rateLimitMiddleware } = createAuth(deps);

  app.get('/healthz', (c) =>
    c.json({
      ok: true,
      store: config.storeDriver,
      cache: config.cacheDriver,
      providers: config.providers.enabled,
      ts: Date.now(),
    }),
  );

  app.use('/v1/*', authMiddleware);
  app.use('/v1/*', rateLimitMiddleware);

  app.post('/v1/ask', async (c) => {
    const auth = c.get('auth');
    const requestId = randomUUID();

    const raw = await c.req.text();
    let body: AskBody;
    try {
      body = JSON.parse(raw || '{}');
    } catch {
      return c.json({ error: 'invalid_json' }, 400);
    }
    if (!body?.prompt || typeof body.prompt !== 'string') return c.json({ error: 'missing_prompt' }, 400);
    if (body.prompt.length > 100_000) return c.json({ error: 'prompt_too_large' }, 413);

    // Idempotency: replay on body match, reject on key reuse with a different body.
    const idemKey = c.req.header('idempotency-key');
    const bodyHash = sha256(raw);
    if (idemKey) {
      const rec = await cache.idempotencyGet(`${auth.clientId}:${idemKey}`);
      if (rec) {
        if (rec.bodyHash !== bodyHash) return c.json({ error: 'idempotency_key_reuse' }, 409);
        return c.json(rec.response as Record<string, unknown>);
      }
    }

    try {
      // Pre-flight daily cost cap — reject *before* spending on a fan-out.
      const spent = await cache.getDailyCost(auth.clientId);
      if (spent >= auth.dailyCostCapUsd) {
        return c.json({ error: 'daily_cost_cap_exceeded', spent_usd: spent.toFixed(6), cap_usd: auth.dailyCostCapUsd }, 429);
      }

      // Resolve/create the thread under a lock (verify ownership).
      const threadId = await cache.withLock(`thread:new:${body.thread_id ?? requestId}`, async () => {
        if (body.thread_id) {
          const t = await store.getThread(body.thread_id);
          if (!t || t.clientId !== auth.clientId) throw new Error('thread_not_found');
          await store.touchThread(t.id);
          return t.id;
        }
        const created = await store.createThread(auth.clientId, body.prompt!.slice(0, 80));
        return created.id;
      });

      // Shared memory (sliding window, includes prior answers).
      const recent = await store.recentMemoryTurns(threadId, config.maxMemoryTurns);
      const budget = typeof body.memory_token_budget === 'number' ? body.memory_token_budget : config.memoryTokenBudget;
      const memory = buildSharedMemory(recent, budget);
      const memPrompt = memoryToPrompt(memory);
      const fullPrompt = memPrompt ? `${memPrompt}\n\nUser: ${body.prompt}` : body.prompt;

      const providers = (
        Array.isArray(body.providers)
          ? body.providers.filter((p): p is ProviderId => config.providers.enabled.includes(p))
          : config.providers.enabled
      ) as ProviderId[];

      const result = await fanout(adapters, {
        prompt: fullPrompt,
        systemPrompt: 'You are one of several AI models answering the same question. Answer directly and do not reference other models.',
        providers,
        models: config.providers.models,
        temperature: typeof body.temperature === 'number' ? body.temperature : undefined,
        maxTokens: typeof body.max_tokens === 'number' ? body.max_tokens : undefined,
        timeoutMs: config.providerTimeoutMs,
      });

      // Price each response from the pricing table (provider cost fields are '0').
      const costs: Record<string, string> = {};
      for (const r of result.responses) {
        if (r.error) {
          costs[r.provider] = '0';
          continue;
        }
        const pricing = await store.resolvePricing(r.provider, r.model);
        costs[r.provider] = pricing ? computeCostUsd(r.tokensIn, r.tokensOut, pricing) : r.costUsd;
      }
      const totalCost = Object.values(costs).reduce((a, b) => a + Number(b), 0);
      const canonical = pickCanonical(result.responses, config.primaryMemoryProvider);

      // Persist turn + responses + audit under the per-thread lock.
      await cache.withLock(`thread:${threadId}`, async () => {
        const turn = await store.createTurn({
          threadId,
          userPrompt: body.prompt!,
          idempotencyKey: idemKey ?? null,
          sharedMemory: memory,
        });
        const rows: TurnResponseInput[] = result.responses.map((r) => ({
          provider: r.provider,
          model: r.model,
          answer: r.answer || null,
          tokensIn: r.tokensIn,
          tokensOut: r.tokensOut,
          latencyMs: r.latencyMs,
          costUsd: costs[r.provider] ?? r.costUsd,
          raw: r.raw,
          error: r.error,
        }));
        await store.saveTurnResponses(turn.id, rows, canonical);
        await store.audit({
          requestId,
          clientId: auth.clientId,
          action: 'ask',
          meta: { thread_id: threadId, providers, completed: result.completed, failed: result.failed, cost_usd: totalCost.toFixed(6) },
        });
      });

      await cache.incrDailyCost(auth.clientId, totalCost);

      const bundled = buildResponse({ requestId, clientId: auth.clientId, threadId, prompt: body.prompt }, memory, result, costs);
      if (idemKey) await cache.idempotencySet(`${auth.clientId}:${idemKey}`, { bodyHash, response: bundled }, config.idempotencyTtlSeconds);
      return c.json(bundled);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (msg === 'thread_not_found') return c.json({ error: 'thread_not_found' }, 404);
      if (msg.startsWith('lock_unavailable')) return c.json({ error: 'thread_busy', retry_after_ms: 1000 }, 423);
      log.error('ask_failed', { requestId, err: msg });
      return c.json({ error: 'internal', request_id: requestId }, 500);
    }
  });

  app.get('/v1/threads/:id', async (c) => {
    const auth = c.get('auth');
    const t = await store.getThread(c.req.param('id'));
    if (!t || t.clientId !== auth.clientId) return c.json({ error: 'thread_not_found' }, 404);
    const turns = await store.recentMemoryTurns(t.id, 50);
    return c.json({ thread: t, turns });
  });

  app.notFound((c) => c.json({ error: 'not_found' }, 404));
  return app;
}
