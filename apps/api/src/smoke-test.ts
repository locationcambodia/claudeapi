// Zero-dependency smoke test: in-memory store + cache + provider stubs, driven
// through the Hono app with app.request() (no network, no keys, no Docker).
//
//   npm run smoke

import { createHash, randomUUID } from 'node:crypto';
import { createStore } from '@claudeapi/store';
import { createCache } from '@claudeapi/cache';
import { createAdapters } from '@claudeapi/wrappers';
import { config } from './config';
import { createApp } from './app';

async function main(): Promise<void> {
  const store = await createStore({ driver: 'memory' });
  const cache = await createCache({ driver: 'memory' });
  const adapters = createAdapters({ enabled: config.providers.enabled, models: config.providers.models, keys: {} });

  const key = `sk-smoke-${randomUUID()}`;
  await store.createClient({ name: 'smoke', apiKeyHash: createHash('sha256').update(key).digest('hex') });

  const app = createApp({ store, cache, adapters, config });
  const h = { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };

  let pass = 0;
  let fail = 0;
  const check = (name: string, cond: boolean) => {
    if (cond) {
      pass++;
      console.log('  ✓', name);
    } else {
      fail++;
      console.log('  ✗', name);
    }
  };

  const health = await app.request('/healthz');
  check('healthz 200', health.status === 200);

  const noauth = await app.request('/v1/ask', { method: 'POST', body: '{}' });
  check('missing auth -> 401', noauth.status === 401);

  const askRes = await app.request('/v1/ask', {
    method: 'POST',
    headers: h,
    body: JSON.stringify({ prompt: 'Explain quantum entanglement like I am 12' }),
  });
  const ask = (await askRes.json()) as any;
  check('ask -> 200', askRes.status === 200);
  check(`one response per enabled provider (${config.providers.enabled.length})`, ask.responses?.length === config.providers.enabled.length);
  check('thread_id present', typeof ask.thread_id === 'string');
  check('aggregate present', ask.aggregate && typeof ask.aggregate.total_latency_ms === 'number');

  const follow = await app.request('/v1/ask', {
    method: 'POST',
    headers: h,
    body: JSON.stringify({ prompt: 'Now say it in one sentence.', thread_id: ask.thread_id }),
  });
  const followBody = (await follow.json()) as any;
  check('follow-up same thread -> 200', follow.status === 200);
  check('memory carried prior turn', followBody.shared_memory?.thread_turns?.length >= 1);

  const threadView = await app.request(`/v1/threads/${ask.thread_id}`, { headers: h });
  check('GET thread -> 200', threadView.status === 200);

  const ik = randomUUID();
  const idemHeaders = { ...h, 'Idempotency-Key': ik };
  const r1 = await app.request('/v1/ask', { method: 'POST', headers: idemHeaders, body: JSON.stringify({ prompt: 'idem test' }) });
  const b1 = (await r1.json()) as any;
  const r2 = await app.request('/v1/ask', { method: 'POST', headers: idemHeaders, body: JSON.stringify({ prompt: 'idem test' }) });
  const b2 = (await r2.json()) as any;
  check('idempotent replay returns same request_id', b1.request_id === b2.request_id);

  const r3 = await app.request('/v1/ask', { method: 'POST', headers: idemHeaders, body: JSON.stringify({ prompt: 'different body, same key' }) });
  check('idempotency-key reuse with new body -> 409', r3.status === 409);

  console.log(`\n${pass} passed, ${fail} failed`);
  await store.close();
  await cache.close();
  process.exit(fail ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
