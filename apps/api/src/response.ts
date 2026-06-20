// Builds the bundled JSON response (snake_case public contract).

import type { FanoutResult } from './fanout';
import type { SharedMemory } from './memory';

export interface ResponseContext {
  requestId: string;
  clientId: string;
  threadId: string;
  prompt: string;
}

export function buildResponse(
  ctx: ResponseContext,
  memory: SharedMemory,
  fanout: FanoutResult,
  costs: Record<string, string>,
) {
  const totalCost = fanout.responses.reduce((acc, r) => acc + Number(costs[r.provider] ?? r.costUsd), 0);

  return {
    request_id: ctx.requestId,
    client_id: ctx.clientId,
    thread_id: ctx.threadId,
    prompt: ctx.prompt,
    shared_memory: {
      thread_turns: memory.threadTurns,
      budget_tokens_used: memory.budgetTokensUsed,
    },
    responses: fanout.responses.map((r) => ({
      provider: r.provider,
      model: r.model,
      answer: r.answer,
      latency_ms: r.latencyMs,
      tokens_in: r.tokensIn,
      tokens_out: r.tokensOut,
      cost_usd: costs[r.provider] ?? r.costUsd,
      raw: r.raw,
      error: r.error,
    })),
    aggregate: {
      total_latency_ms: fanout.totalLatencyMs,
      total_cost_usd: totalCost.toFixed(6),
      completed: fanout.completed,
      failed: fanout.failed,
    },
  };
}
