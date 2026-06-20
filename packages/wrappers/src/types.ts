// Shared contract every provider adapter implements. Adapters normalize their
// own SDK/REST shape into ProviderResponse and never throw — errors come back
// as a structured { code, message }.

export type ProviderId = 'openai' | 'anthropic' | 'google' | 'mistral' | 'xai';

export const ALL_PROVIDERS: ProviderId[] = ['openai', 'anthropic', 'google', 'mistral', 'xai'];

export interface ProviderRequest {
  provider: ProviderId;
  model: string;
  systemPrompt?: string;
  prompt: string;
  temperature?: number;
  maxTokens?: number;
}

export interface ProviderError {
  code: string;
  message: string;
}

export interface ProviderResponse {
  provider: ProviderId;
  model: string;
  answer: string;
  tokensIn: number;
  tokensOut: number;
  latencyMs: number;
  costUsd: string; // string to avoid float drift; recomputed from the pricing table downstream
  raw: unknown;
  error: ProviderError | null;
}

export interface ProviderAdapter {
  id: ProviderId;
  complete(req: ProviderRequest): Promise<ProviderResponse>;
}

// Naive token estimate (4 chars ~= 1 token) for when a provider returns no usage.
export function estimateTokens(text: string): number {
  return Math.ceil((text?.length ?? 0) / 4);
}

export function errorResponse(
  provider: ProviderId,
  model: string,
  err: unknown,
  latencyMs: number,
): ProviderResponse {
  const message = err instanceof Error ? err.message : String(err);
  const code =
    err && typeof err === 'object' && 'code' in err && (err as { code?: unknown }).code
      ? String((err as { code: unknown }).code)
      : 'error';
  return { provider, model, answer: '', tokensIn: 0, tokensOut: 0, latencyMs, costUsd: '0', raw: null, error: { code, message } };
}

// Deterministic stub so the whole system runs with zero provider keys.
export function stubResponse(
  provider: ProviderId,
  model: string,
  req: ProviderRequest,
  latencyMs: number,
): ProviderResponse {
  const preview = req.prompt.slice(0, 80);
  const ellipsis = req.prompt.length > 80 ? '…' : '';
  return {
    provider,
    model,
    answer: `[stub/${provider}] ${model} would answer: "${preview}${ellipsis}"`,
    tokensIn: estimateTokens((req.systemPrompt ?? '') + req.prompt),
    tokensOut: 24,
    latencyMs,
    costUsd: '0',
    raw: { stub: true, model },
    error: null,
  };
}
