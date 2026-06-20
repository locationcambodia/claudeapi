// Sliding-window shared memory. Takes the store's recent turns (each already
// carrying a canonical answer) and keeps the newest that fit the token budget.

import { estimateTokens } from '@claudeapi/wrappers';
import type { MemoryTurn } from '@claudeapi/store';

export interface SharedMemory {
  threadTurns: Array<{ userPrompt: string; answer: string | null }>;
  budgetTokensUsed: number;
}

export function buildSharedMemory(turns: MemoryTurn[], budget: number): SharedMemory {
  const kept: SharedMemory['threadTurns'] = [];
  let used = 0;
  const effective = Math.floor(budget * 0.9); // reserve headroom

  // `turns` arrive newest-first; accumulate until the budget is spent.
  for (const t of turns) {
    const tokens = estimateTokens(t.userPrompt + (t.answer ?? ''));
    if (used + tokens > effective) break;
    kept.push({ userPrompt: t.userPrompt, answer: t.answer });
    used += tokens;
  }
  kept.reverse(); // chronological for the prompt
  return { threadTurns: kept, budgetTokensUsed: used };
}

export function memoryToPrompt(memory: SharedMemory): string {
  if (memory.threadTurns.length === 0) return '';
  const blocks = memory.threadTurns.map((t, i) => {
    const answer = t.answer ? `\nAssistant: ${t.answer}` : '';
    return `[Turn ${i + 1}]\nUser: ${t.userPrompt}${answer}`;
  });
  return `Shared memory (most recent ${memory.threadTurns.length} turns):\n${blocks.join('\n\n')}`;
}
