// Drizzle schema (the richer one from the API project): tenants, conversations,
// per-provider responses, a pricing table, and an append-only audit log.

import {
  pgTable,
  uuid,
  text,
  timestamp,
  integer,
  numeric,
  jsonb,
  bigserial,
  primaryKey,
  index,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const clients = pgTable(
  'clients',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    name: text('name').notNull(),
    plan: text('plan').notNull().default('free'),
    apiKeyHash: text('api_key_hash').notNull(),
    rateLimitPerMin: integer('rate_limit_per_min').notNull().default(60),
    dailyCostCapUsd: numeric('daily_cost_cap_usd', { precision: 12, scale: 4 }).notNull().default('10.0000'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    apiKeyHashIdx: uniqueIndex('clients_api_key_hash_idx').on(t.apiKeyHash),
  }),
);

export const threads = pgTable(
  'threads',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    title: text('title'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    lastActiveAt: timestamp('last_active_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    clientIdx: index('threads_client_idx').on(t.clientId, t.lastActiveAt),
  }),
);

export const turns = pgTable(
  'turns',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    threadId: uuid('thread_id')
      .notNull()
      .references(() => threads.id, { onDelete: 'cascade' }),
    userPrompt: text('user_prompt').notNull(),
    canonicalAnswer: text('canonical_answer'),
    sharedMemorySnapshot: jsonb('shared_memory_snapshot'),
    idempotencyKey: text('idempotency_key'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    threadIdx: index('turns_thread_idx').on(t.threadId, t.createdAt),
  }),
);

export const turnResponses = pgTable(
  'turn_responses',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    turnId: uuid('turn_id')
      .notNull()
      .references(() => turns.id, { onDelete: 'cascade' }),
    provider: text('provider').notNull(),
    model: text('model').notNull(),
    answer: text('answer'),
    tokensIn: integer('tokens_in').notNull().default(0),
    tokensOut: integer('tokens_out').notNull().default(0),
    latencyMs: integer('latency_ms').notNull().default(0),
    costUsd: numeric('cost_usd', { precision: 12, scale: 6 }).notNull().default('0.000000'),
    raw: jsonb('raw'),
    error: jsonb('error'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    turnIdx: index('turn_responses_turn_idx').on(t.turnId),
  }),
);

export const providerModels = pgTable(
  'provider_models',
  {
    provider: text('provider').notNull(),
    model: text('model').notNull(),
    inputCostPer1mUsd: numeric('input_cost_per_1m_usd', { precision: 12, scale: 6 }).notNull(),
    outputCostPer1mUsd: numeric('output_cost_per_1m_usd', { precision: 12, scale: 6 }).notNull(),
    effectiveFrom: timestamp('effective_from', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.provider, t.model, t.effectiveFrom] }),
    lookupIdx: index('provider_models_lookup_idx').on(t.provider, t.model, t.effectiveFrom.desc()),
  }),
);

export const auditLog = pgTable(
  'audit_log',
  {
    id: bigserial('id', { mode: 'bigint' }).primaryKey(),
    requestId: uuid('request_id').notNull(),
    clientId: uuid('client_id'),
    ts: timestamp('ts', { withTimezone: true }).notNull().defaultNow(),
    action: text('action').notNull(),
    meta: jsonb('meta'),
  },
  (t) => ({
    tsIdx: index('audit_log_ts_idx').on(t.ts.desc()),
  }),
);
