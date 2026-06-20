import { type ProviderAdapter, type ProviderId } from './types';
import { makeOpenAICompatible } from './openai-compatible';
import { makeAnthropic } from './anthropic';
import { makeGoogle } from './google';

export * from './types';

export interface AdaptersConfig {
  enabled: ProviderId[];
  models: Record<ProviderId, string>;
  keys: Partial<Record<ProviderId, string | undefined>>;
}

// Build all five adapters. The fan-out only calls the enabled subset, but we
// register everyone so per-request `providers` overrides work.
export function createAdapters(cfg: AdaptersConfig): Record<ProviderId, ProviderAdapter> {
  const k = cfg.keys;
  return {
    openai: makeOpenAICompatible('openai', 'https://api.openai.com/v1', k.openai),
    anthropic: makeAnthropic(k.anthropic),
    google: makeGoogle(k.google),
    mistral: makeOpenAICompatible('mistral', 'https://api.mistral.ai/v1', k.mistral),
    xai: makeOpenAICompatible('xai', 'https://api.x.ai/v1', k.xai),
  };
}
