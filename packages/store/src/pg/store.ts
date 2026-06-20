// Postgres + Drizzle implementation of Store. Loaded only when DATABASE_URL is
// set. `ready()` seeds the pricing table on first boot so cost works out of box.

import { and, desc, eq, sql } from 'drizzle-orm';
import {
  type Store,
  type Client,
  type CreateClientInput,
  type Thread,
  type Turn,
  type MemoryTurn,
  type TurnResponseInput,
  type CreateTurnInput,
  type AuditEntry,
} from '../types';
import { type PricingRow, DEFAULT_PRICING } from '../pricing';
import { makeDb, type Db } from './client';
import { clients, threads, turns, turnResponses, providerModels, auditLog } from './schema';

const iso = (d: Date | string): string => (typeof d === 'string' ? d : d.toISOString());

function toClient(row: typeof clients.$inferSelect): Client {
  return {
    id: row.id,
    name: row.name,
    plan: row.plan,
    apiKeyHash: row.apiKeyHash,
    rateLimitPerMin: row.rateLimitPerMin,
    dailyCostCapUsd: Number(row.dailyCostCapUsd),
    createdAt: iso(row.createdAt),
  };
}

export function createPgStore(url: string): Store {
  const { sql: pg, db } = makeDb(url);

  return {
    async getClientByApiKeyHash(hash) {
      const rows = await db.select().from(clients).where(eq(clients.apiKeyHash, hash)).limit(1);
      return rows[0] ? toClient(rows[0]) : null;
    },

    async createClient(input: CreateClientInput) {
      const [row] = await db
        .insert(clients)
        .values({
          name: input.name,
          apiKeyHash: input.apiKeyHash,
          plan: input.plan ?? 'free',
          rateLimitPerMin: input.rateLimitPerMin ?? 60,
          dailyCostCapUsd: String(input.dailyCostCapUsd ?? 10),
        })
        .returning();
      return toClient(row!);
    },

    async getThread(id) {
      const rows = await db.select().from(threads).where(eq(threads.id, id)).limit(1);
      const t = rows[0];
      if (!t) return null;
      return {
        id: t.id,
        clientId: t.clientId,
        title: t.title,
        createdAt: iso(t.createdAt),
        lastActiveAt: iso(t.lastActiveAt),
      } satisfies Thread;
    },

    async createThread(clientId, title) {
      const [row] = await db.insert(threads).values({ clientId, title }).returning();
      return {
        id: row!.id,
        clientId: row!.clientId,
        title: row!.title,
        createdAt: iso(row!.createdAt),
        lastActiveAt: iso(row!.lastActiveAt),
      } satisfies Thread;
    },

    async touchThread(id) {
      await db.update(threads).set({ lastActiveAt: new Date() }).where(eq(threads.id, id));
    },

    async createTurn(input: CreateTurnInput) {
      const [row] = await db
        .insert(turns)
        .values({
          threadId: input.threadId,
          userPrompt: input.userPrompt,
          idempotencyKey: input.idempotencyKey,
          sharedMemorySnapshot: input.sharedMemory as object,
        })
        .returning();
      return {
        id: row!.id,
        threadId: row!.threadId,
        userPrompt: row!.userPrompt,
        idempotencyKey: row!.idempotencyKey,
        createdAt: iso(row!.createdAt),
      } satisfies Turn;
    },

    async saveTurnResponses(turnId, rows: TurnResponseInput[], canonicalAnswer) {
      if (rows.length > 0) {
        await db.insert(turnResponses).values(
          rows.map((r) => ({
            turnId,
            provider: r.provider,
            model: r.model,
            answer: r.answer,
            tokensIn: r.tokensIn,
            tokensOut: r.tokensOut,
            latencyMs: r.latencyMs,
            costUsd: r.costUsd,
            raw: r.raw as object,
            error: r.error as object,
          })),
        );
      }
      await db.update(turns).set({ canonicalAnswer }).where(eq(turns.id, turnId));
    },

    async recentMemoryTurns(threadId, limit) {
      const rows = await db
        .select({ userPrompt: turns.userPrompt, canonicalAnswer: turns.canonicalAnswer, createdAt: turns.createdAt })
        .from(turns)
        .where(eq(turns.threadId, threadId))
        .orderBy(desc(turns.createdAt))
        .limit(limit);
      return rows.map((r) => ({ userPrompt: r.userPrompt, answer: r.canonicalAnswer, createdAt: iso(r.createdAt) }) satisfies MemoryTurn);
    },

    async resolvePricing(provider, model): Promise<PricingRow | null> {
      const rows = await db
        .select()
        .from(providerModels)
        .where(and(eq(providerModels.provider, provider), eq(providerModels.model, model)))
        .orderBy(desc(providerModels.effectiveFrom))
        .limit(1);
      const row = rows[0];
      return row ? { inputPer1m: Number(row.inputCostPer1mUsd), outputPer1m: Number(row.outputCostPer1mUsd) } : null;
    },

    async audit(entry: AuditEntry) {
      await db.insert(auditLog).values({
        requestId: entry.requestId,
        clientId: entry.clientId,
        action: entry.action,
        meta: entry.meta as object,
      });
    },

    async ready() {
      await pg`select 1`;
      const existing = await db.select({ provider: providerModels.provider }).from(providerModels).limit(1);
      if (existing.length === 0) {
        await db
          .insert(providerModels)
          .values(
            DEFAULT_PRICING.map((p) => ({
              provider: p.provider,
              model: p.model,
              inputCostPer1mUsd: String(p.inputPer1m),
              outputCostPer1mUsd: String(p.outputPer1m),
            })),
          )
          .onConflictDoNothing();
      }
    },

    async close() {
      await pg.end();
    },
  };
}

// `sql` import kept for callers that want raw access; referenced to avoid lint noise.
export const __rawSql = sql;
