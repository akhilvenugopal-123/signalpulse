import { loadLLMConfig, type LLMConfig } from "./config";
import { createGeminiProvider } from "./providers/gemini";
import { createOllamaProvider } from "./providers/ollama";
import { withRateLimit } from "./rate-limit";
import { withRetry, type RetryOptions } from "./retry";
import type { LLMProvider, ProviderId } from "./types";

export interface CreateProviderOptions {
  /** Retry settings, or false to turn retries off. Default: 3 attempts with backoff. */
  retry?: RetryOptions | false;
}

/** Builds the provider described by `config`, wrapped in retries. */
export function createProvider(
  config: LLMConfig,
  options: CreateProviderOptions = {},
): LLMProvider {
  // Paced first, then retried: every attempt, retries included, goes through the limiter.
  const provider =
    config.provider === "gemini"
      ? withRateLimit(createGeminiProvider({ apiKey: config.apiKey, models: config.models }), {
          requestsPerMinute: config.requestsPerMinute,
        })
      : createOllamaProvider({
          host: config.host,
          models: config.models,
          contextLength: config.contextLength,
        });
  return options.retry === false ? provider : withRetry(provider, options.retry);
}

/** Shortcut: read the environment and build that provider. */
export function providerFromEnv(
  provider?: ProviderId,
  options?: CreateProviderOptions,
  env: Record<string, string | undefined> = process.env,
): LLMProvider {
  return createProvider(loadLLMConfig(env, provider), options);
}
