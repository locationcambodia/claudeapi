import type { PricingRow } from './pricing';

export interface Client {
  id: string;
  name: string;
  plan: string;
  apiKeyHash: string;
  rateLimitPerMin: number;
  dailyCostCapUsd: number;
  createdAt: string;
}

export interface CreateClientInput {
  name: string;
  apiKeyHash: string;
  plan?: string;
  rateLimitPerMin?: number;
  dailyCostCapUsd?: number;
}

export interface Thread {
  id: string;
  clientId: string;
  title: string | null;
  createdAt: string;
  lastActiveAt: string;
}

export interface Turn {
  id: string;
  threadId: string;
  userPrompt: string;
  idempotencyKey: string | null;
  createdAt: string;
}

// What memory needs: the prompt plus the canonical answer chosen at write time.
export interface MemoryTurn {
  userPrompt: string;
  answer: string | null;
  createdAt: string;
}

export interface TurnResponseInput {
  provider: string;
  model: string;
  answer: string | null;
  tokensIn: number;
  tokensOut: number;
  latencyMs: number;
  costUsd: string;
  raw: unknown;
  error: { code: string; message: string } | null;
}

export interface CreateTurnInput {
  threadId: string;
  userPrompt: string;
  idempotencyKey: string | null;
  sharedMemory: unknown;
}

export interface AuditEntry {
  requestId: string;
  clientId: string | null;
  action: string;
  meta: unknown;
}

export interface Store {
  // clients
  getClientByApiKeyHash(hash: string): Promise<Client | null>;
  createClient(input: CreateClientInput): Promise<Client>;
  // threads
  getThread(id: string): Promise<Thread | null>;
  createThread(clientId: string, title: string | null): Promise<Thread>;
  touchThread(id: string): Promise<void>;
  // turns
  createTurn(input: CreateTurnInput): Promise<Turn>;
  saveTurnResponses(turnId: string, responses: TurnResponseInput[], canonicalAnswer: string | null): Promise<void>;
  recentMemoryTurns(threadId: string, limit: number): Promise<MemoryTurn[]>;
  // pricing & audit
  resolvePricing(provider: string, model: string): Promise<PricingRow | null>;
  audit(entry: AuditEntry): Promise<void>;
  // lifecycle
  ready(): Promise<void>;
  close(): Promise<void>;
}
