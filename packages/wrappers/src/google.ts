// Google Gemini adapter via the generateContent REST endpoint. fetch-based.

import { type ProviderAdapter, estimateTokens, errorResponse, stubResponse } from './types';

export function makeGoogle(apiKey?: string): ProviderAdapter {
  return {
    id: 'google',
    async complete(req) {
      const t0 = Date.now();
      if (!apiKey) return stubResponse('google', req.model, req, Date.now() - t0);
      try {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${req.model}:generateContent?key=${apiKey}`;
        const body: Record<string, unknown> = {
          contents: [{ role: 'user', parts: [{ text: req.prompt }] }],
        };
        if (req.systemPrompt) body.systemInstruction = { parts: [{ text: req.systemPrompt }] };
        if (req.temperature != null || req.maxTokens != null) {
          body.generationConfig = { temperature: req.temperature, maxOutputTokens: req.maxTokens };
        }

        const res = await fetch(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        });

        if (!res.ok) {
          const text = await res.text();
          return errorResponse(
            'google',
            req.model,
            Object.assign(new Error(`http_${res.status}: ${text.slice(0, 200)}`), { code: `http_${res.status}` }),
            Date.now() - t0,
          );
        }

        const data = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
          usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
        };
        const answer = (data.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? '').join('');
        return {
          provider: 'google',
          model: req.model,
          answer,
          tokensIn: data.usageMetadata?.promptTokenCount ?? estimateTokens(req.prompt),
          tokensOut: data.usageMetadata?.candidatesTokenCount ?? estimateTokens(answer),
          latencyMs: Date.now() - t0,
          costUsd: '0',
          raw: data,
          error: null,
        };
      } catch (e) {
        return errorResponse('google', req.model, e, Date.now() - t0);
      }
    },
  };
}
