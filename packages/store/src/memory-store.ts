// In-process store. Default driver — no Postgres, no Docker. Everything lives in
// Maps and is lost on restart (fine for dev and the smoke test).

import { randomUUID } from 'node:crypto';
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
} from './types';
import { type PricingRow, DEFAULT_PRICING } from './pricing';

interface StoredTurn {
  id: string;
  threadId: string;
  userPrompt: string;
  idempotencyKey: string | null;
  canonicalAnswer: string | null;
  sharedMemory: unknown;
  createdAt: string;
}

export function createMemoryStore(): Store {
  const clients = new Map<string, Client>();
  const clientByHash = new Map<string, string>();
  const threads = new Map<string, Thread>();
  const turns: StoredTurn[] = [];
  const responses = new Map<string, TurnResponseInput[]>();
  const pricing = new Map<string, PricingRow>();
  for (const p of DEFAULT_PRICING) pricing.set(`${p.provider}:${p.model}`, { inputPer1m: p.inputPer1m, outputPer1m: p.outputPer1m });

  return {
    async getClientByApiKeyHash(hash) {
      const id = clientByHash.get(hash);
      return id ? clients.get(id) ?? null : null;
    },

    async createClient(input: CreateClientInput) {
      const client: Client = {
        id: randomUUID(),
        name: input.name,
        plan: input.plan ?? 'free',
        apiKeyHash: input.apiKeyHash,
        rateLimitPerMin: input.rateLimitPerMin ?? 60,
        dailyCostCapUsd: input.dailyCostCapUsd ?? 10,
        createdAt: new Date().toISOString(),
      };
      clients.set(client.id, client);
      clientByHash.set(client.apiKeyHash, client.id);
      return client;
    },

    async getThread(id) {
      return threads.get(id) ?? null;
    },

    async createThread(clientId, title) {
      const now = new Date().toISOString();
      const thread: Thread = { id: randomUUID(), clientId, title, createdAt: now, lastActiveAt: now };
      threads.set(thread.id, thread);
      return thread;
    },

    async touchThread(id) {
      const t = threads.get(id);
      if (t) t.lastActiveAt = new Date().toISOString();
    },

    async createTurn(input: CreateTurnInput) {
      const turn: StoredTurn = {
        id: randomUUID(),
        threadId: input.threadId,
        userPrompt: input.userPrompt,
        idempotencyKey: input.idempotencyKey,
        canonicalAnswer: null,
        sharedMemory: input.sharedMemory,
        createdAt: new Date().toISOString(),
      };
      turns.push(turn);
      return {
        id: turn.id,
        threadId: turn.threadId,
        userPrompt: turn.userPrompt,
        idempotencyKey: turn.idempotencyKey,
        createdAt: turn.createdAt,
      } satisfies Turn;
    },

    async saveTurnResponses(turnId, rows: TurnResponseInput[], canonicalAnswer) {
      responses.set(turnId, rows);
      const turn = turns.find((t) => t.id === turnId);
      if (turn) turn.canonicalAnswer = canonicalAnswer;
    },

    async recentMemoryTurns(threadId, limit) {
      return turns
        .filter((t) => t.threadId === threadId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, limit)
        .map((t) => ({ userPrompt: t.userPrompt, answer: t.canonicalAnswer, createdAt: t.createdAt }) satisfies MemoryTurn);
    },

    async resolvePricing(provider, model) {
      return pricing.get(`${provider}:${model}`) ?? null;
    },

    async audit(_entry: AuditEntry) {
      // no-op in memory mode
    },

    async ready() {},
    async close() {},
  };
}
