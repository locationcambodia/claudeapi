// Pricing lives in the store so cost is a single source of truth. The pg driver
// seeds provider_models from DEFAULT_PRICING on first boot; the memory driver
// uses it directly.

export interface PricingRow {
  inputPer1m: number;
  outputPer1m: number;
}

export function computeCostUsd(tokensIn: number, tokensOut: number, pricing: PricingRow): string {
  const cost = (tokensIn / 1_000_000) * pricing.inputPer1m + (tokensOut / 1_000_000) * pricing.outputPer1m;
  return cost.toFixed(6); // fixed notation, never scientific
}

export interface PricingSeed {
  provider: string;
  model: string;
  inputPer1m: number;
  outputPer1m: number;
}

// USD per 1M tokens. Illustrative current-ish numbers — edit/extend as needed.
export const DEFAULT_PRICING: PricingSeed[] = [
  { provider: 'anthropic', model: 'claude-opus-4-8', inputPer1m: 5, outputPer1m: 25 },
  { provider: 'anthropic', model: 'claude-sonnet-4-6', inputPer1m: 3, outputPer1m: 15 },
  { provider: 'anthropic', model: 'claude-haiku-4-5', inputPer1m: 1, outputPer1m: 5 },
  { provider: 'openai', model: 'gpt-4o', inputPer1m: 2.5, outputPer1m: 10 },
  { provider: 'openai', model: 'gpt-4o-mini', inputPer1m: 0.15, outputPer1m: 0.6 },
  { provider: 'google', model: 'gemini-2.0-flash', inputPer1m: 0.1, outputPer1m: 0.4 },
  { provider: 'google', model: 'gemini-1.5-pro', inputPer1m: 1.25, outputPer1m: 5 },
  { provider: 'mistral', model: 'mistral-large-latest', inputPer1m: 2, outputPer1m: 6 },
  { provider: 'xai', model: 'grok-2-latest', inputPer1m: 2, outputPer1m: 10 },
];
