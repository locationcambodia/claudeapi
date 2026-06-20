// Anthropic adapter via the official SDK (lazily imported so memory/stub mode
// runs without the package installed). Sampling params are deliberately omitted
// because Opus 4.x rejects temperature/top_p with a 400.

import { type ProviderAdapter, estimateTokens, errorResponse, stubResponse } from './types';

export function makeAnthropic(apiKey?: string): ProviderAdapter {
  return {
    id: 'anthropic',
    async complete(req) {
      const t0 = Date.now();
      if (!apiKey) return stubResponse('anthropic', req.model, req, Date.now() - t0);
      try {
        // Variable specifier keeps tsc from requiring the module to be present at type-check.
        const pkg = '@anthropic-ai/sdk';
        const mod: any = await import(pkg);
        const Anthropic = mod.default ?? mod.Anthropic;
        const client = new Anthropic({ apiKey });

        const res: any = await client.messages.create({
          model: req.model,
          max_tokens: req.maxTokens ?? 1024,
          system: req.systemPrompt,
          messages: [{ role: 'user', content: req.prompt }],
        });

        const answer = (res.content ?? [])
          .filter((b: any) => b.type === 'text')
          .map((b: any) => b.text)
          .join('');

        return {
          provider: 'anthropic',
          model: req.model,
          answer,
          tokensIn: res.usage?.input_tokens ?? estimateTokens(req.prompt),
          tokensOut: res.usage?.output_tokens ?? estimateTokens(answer),
          latencyMs: Date.now() - t0,
          costUsd: '0',
          raw: res,
          error: null,
        };
      } catch (e) {
        return errorResponse('anthropic', req.model, e, Date.now() - t0);
      }
    },
  };
}
