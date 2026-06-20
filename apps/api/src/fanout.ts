// Fan-out orchestrator. Promise.allSettled with a per-provider race timeout.
// Returns every provider's response (success or normalized error) — never throws.

import {
  type ProviderAdapter,
  type ProviderId,
  type ProviderRequest,
  type ProviderResponse,
  errorResponse,
} from '@claudeapi/wrappers';

export interface FanoutOptions {
  prompt: string;
  systemPrompt?: string;
  providers: ProviderId[];
  models: Record<ProviderId, string>;
  temperature?: number;
  maxTokens?: number;
  timeoutMs: number;
}

export interface FanoutResult {
  responses: ProviderResponse[];
  totalLatencyMs: number;
  completed: number;
  failed: number;
}

async function callOne(adapter: ProviderAdapter, req: ProviderRequest, timeoutMs: number): Promise<ProviderResponse> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(Object.assign(new Error(`provider_timeout_${timeoutMs}ms`), { code: 'timeout' })),
      timeoutMs,
    );
  });
  const t0 = Date.now();
  try {
    return await Promise.race([adapter.complete(req), timeout]);
  } catch (e) {
    return errorResponse(req.provider, req.model, e, Date.now() - t0);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function fanout(
  adapters: Record<ProviderId, ProviderAdapter>,
  opts: FanoutOptions,
): Promise<FanoutResult> {
  const start = Date.now();
  const tasks = opts.providers.map((p) => {
    const req: ProviderRequest = {
      provider: p,
      model: opts.models[p],
      prompt: opts.prompt,
      systemPrompt: opts.systemPrompt,
      temperature: opts.temperature,
      maxTokens: opts.maxTokens,
    };
    return callOne(adapters[p], req, opts.timeoutMs);
  });

  const settled = await Promise.allSettled(tasks);
  const responses = settled.map((s, i) =>
    s.status === 'fulfilled' ? s.value : errorResponse(opts.providers[i]!, opts.models[opts.providers[i]!], s.reason, 0),
  );

  const completed = responses.filter((r) => !r.error).length;
  return { responses, totalLatencyMs: Date.now() - start, completed, failed: responses.length - completed };
}
