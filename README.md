# claudeapi — multi-LLM fan-out API with shared memory

Single-entry API that fans one prompt out to 5 LLM providers (OpenAI, Anthropic,
Google, Mistral, xAI) in parallel, threads shared memory through them, persists
every turn, and returns all 5 raw answers + metadata in one response.

This is the 3rd scaffold — it takes the best of the `API` and `APICODEX`
prototypes, fixes every issue from the review, and **runs with zero external
services. No Docker, ever.**

```
Client → POST /v1/ask
  → Auth (sha256 keyed lookup, O(1))
  → Rate limit (token bucket)
  → Idempotency (body-hash guarded replay)
  → Daily cost cap (pre-flight, enforced)
  → Resolve/create thread (per-thread lock)
  → Load shared memory (sliding window + token budget, includes prior answers)
  → Fan out to N providers (Promise.allSettled, per-provider timeout)
  → Price each answer from the pricing table
  → Persist turn + responses + audit (locked)
  → Meter daily cost
  → Return: prompt + memory + N answers + per-provider meta + aggregate
```

## Quick start (no Docker, no Postgres, no Redis, no keys)

```bash
npm install
npm run smoke     # in-memory store + cache + provider stubs; asserts the whole pipeline
npm run dev       # starts the server on :3000 and prints a ready-to-use dev key
```

With the server running:

```bash
curl -s http://localhost:3000/v1/ask \
  -H "Authorization: Bearer sk-dev-localkey" \
  -H "Content-Type: application/json" \
  -d '{"prompt":"Explain quantum entanglement like I am 12"}' | jq
```

Every provider without an API key returns a deterministic `[stub/...]` answer, so
the system is fully exercisable offline.

## Going to real services (still no Docker)

Drivers are chosen by the **presence of env vars** — set what you need:

| Set this | Effect |
|---|---|
| `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` / … | That provider makes real calls instead of stubbing |
| `DATABASE_URL` | Switches from in-memory store to Postgres (e.g. Neon). Run `npm run db:push` then `npm run seed` |
| `REDIS_URL` | Switches rate-limit / idempotency / locks / cost counter to shared Redis |

```bash
cp .env.example .env        # then fill in what you want
# Postgres path:
DATABASE_URL=postgres://... npm run db:push
DATABASE_URL=postgres://... npm run seed -- my-client   # prints an sk-... key
```

Nothing here needs a container. Postgres can be Neon/managed; Redis is optional.

## Layout

```
apps/api              Hono server, fan-out orchestrator, response builder, smoke test
packages/wrappers     5 provider adapters behind one interface (+ stubs)
packages/cache        CachePort: rate limit / idempotency / lock / daily cost
                        → memory driver (default) and redis driver
packages/store        Store: clients/threads/turns/responses/pricing/audit
                        → memory driver (default) and postgres+drizzle driver
scripts/seed.ts       Mint a Postgres API key
```

## API

### `POST /v1/ask`

Headers: `Authorization: Bearer sk-...`, `Content-Type: application/json`,
optional `Idempotency-Key: <uuid>`.

```json
{
  "prompt": "…",
  "thread_id": "optional — omit to start a new thread",
  "memory_token_budget": 8000,
  "providers": ["openai", "anthropic"],
  "temperature": 0.7,
  "max_tokens": 1024
}
```

Returns `request_id`, `thread_id`, `shared_memory`, a `responses[]` entry per
provider (`answer`, `latency_ms`, `tokens_in/out`, `cost_usd`, `raw`, `error`),
and an `aggregate` (`total_latency_ms`, `total_cost_usd`, `completed`, `failed`).

Partial success is the default: if 1/5 providers fails you still get the other 4
plus a structured error entry.

### `GET /v1/threads/:id`

Returns the thread and its recent turns (ownership-checked).

### `GET /healthz`

Unauthenticated; reports active drivers and enabled providers.

## What this fixes vs. the two prototypes

**Taken from `API`:** monorepo shape, rich schema (pricing + audit), `numeric`
costs, provider stubs, sliding-window memory, rate-limit/idempotency/lock
concepts, structured errors, smoke test.

**Taken from `APICODEX`:** lean readable routing, O(1) indexed `sha256` auth
lookup, `drizzle-kit push` (no migration files).

**Fixed from the review:**

- **Boot bug** — app (`app.ts`) is separate from the entry (`index.ts`), which
  always boots. No `import.meta.main` guard.
- **Stale models** — current IDs (`claude-opus-4-8`, `gpt-4o`, …), all
  configurable via env; Anthropic adapter omits sampling params (Opus 4.x 400s).
- **Auth scaling** — single indexed lookup, no per-request hash scan.
- **Cost cap enforced** — checked pre-flight; over-cap requests get `429` before
  any spend, then daily cost is metered.
- **Real idempotency** — body-hash guarded; reuse with a different body is `409`.
- **Memory carries answers** — a deliberate canonical answer per turn (primary
  provider, else longest), not "whichever row sorts first".
- **No Docker** — in-memory drivers by default; Postgres/Redis are opt-in via env.

## Next step (intentionally left as a hook)

Neither prototype aggregated the 5 answers. The pieces are here (canonical-answer
selection already exists); a judge/synthesis pass — one extra model call that
ranks or merges the answers into a `synthesis` field — is the obvious next
feature. Add it in `app.ts` after the fan-out, gated behind a config flag.

## Notes

- Run path is `tsx` (dev/start/smoke) — no build step. For a compiled artifact,
  add a bundler (esbuild/tsup); the code is plain ESM TypeScript.
- The memory store is in-process and resets on restart — perfect for dev and CI,
  not for production. Set `DATABASE_URL` + `REDIS_URL` for durable, multi-instance.
