// OpenAI-compatible /chat/completions adapter. Backs OpenAI, Mistral, and xAI,
// which all speak the same wire shape. Uses fetch — no SDK dependency.

import {
  type ProviderAdapter,
  type ProviderId,
  estimateTokens,
  errorResponse,
  stubResponse,
} from './types';

export function makeOpenAICompatible(provider: ProviderId, baseUrl: string, apiKey?: string): ProviderAdapter {
  return {
    id: provider,
    async complete(req) {
      const t0 = Date.now();
      if (!apiKey) return stubResponse(provider, req.model, req, Date.now() - t0);
      try {
        const messages: Array<{ role: string; content: string }> = [];
        if (req.systemPrompt) messages.push({ role: 'system', content: req.systemPrompt });
        messages.push({ role: 'user', content: req.prompt });

        const res = await fetch(`${baseUrl}/chat/completions`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
          body: JSON.stringify({
            model: req.model,
            messages,
            temperature: req.temperature,
            max_tokens: req.maxTokens ?? 1024,
          }),
        });

        if (!res.ok) {
          const text = await res.text();
          return errorResponse(
            provider,
            req.model,
            Object.assign(new Error(`http_${res.status}: ${text.slice(0, 200)}`), { code: `http_${res.status}` }),
            Date.now() - t0,
          );
        }

        const data = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
          usage?: { prompt_tokens?: number; completion_tokens?: number };
        };
        const answer = data.choices?.[0]?.message?.content ?? '';
        return {
          provider,
          model: req.model,
          answer,
          tokensIn: data.usage?.prompt_tokens ?? estimateTokens(req.prompt),
          tokensOut: data.usage?.completion_tokens ?? estimateTokens(answer),
          latencyMs: Date.now() - t0,
          costUsd: '0',
          raw: data,
          error: null,
        };
      } catch (e) {
        return errorResponse(provider, req.model, e, Date.now() - t0);
      }
    },
  };
}
