import { loadLLMConfig, type LLMConfig } from "./config";
import { DEFAULT_EMBEDDING_DIMENSIONS, type EmbeddingProvider } from "./embeddings";
import { withModelFallback, type FallbackOptions } from "./fallback";
import { createGeminiEmbedder, createGeminiProvider } from "./providers/gemini";
import { createOllamaEmbedder, createOllamaProvider } from "./providers/ollama";
import { createRateLimiter, withRateLimit } from "./rate-limit";
import { retryCall, withRetry, type RetryOptions } from "./retry";
import type { LLMProvider, ProviderId } from "./types";

export interface CreateProviderOptions {
  /** Retry settings, or false to turn retries off. Default: 3 attempts with backoff. */
  retry?: RetryOptions | false;
  /**
   * Falls back from the strong model to the fast one when the strong one is unavailable, or
   * false to fail instead. Default on.
   */
  fallback?: FallbackOptions | false;
}

/**
 * Builds the provider described by `config`:
 *
 *   retry( fallback( rate limit( adapter ) ) )
 *
 * Every attempt, retries included, goes through the limiter. Fallback sits inside retry, so an
 * unavailable strong model moves to the fast one on the first failure instead of being retried.
 */
export function createProvider(
  config: LLMConfig,
  options: CreateProviderOptions = {},
): LLMProvider {
  let provider =
    config.provider === "gemini"
      ? withRateLimit(createGeminiProvider({ apiKey: config.apiKey, models: config.models }), {
          requestsPerMinute: config.requestsPerMinute,
        })
      : createOllamaProvider({
          host: config.host,
          models: config.models,
          contextLength: config.contextLength,
        });
  if (options.fallback !== false) provider = withModelFallback(provider, options.fallback);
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

/**
 * Embedding requests per minute on Gemini. The embedding model has its own quota, separate from
 * the chat models'; indexing sends one batched request and each search one more, so this is
 * generous headroom rather than a tight fit.
 */
const GEMINI_EMBEDDING_RPM = 30;

export interface CreateEmbedderOptions {
  /** Retry settings, or false to turn retries off. Default: 3 attempts with backoff. */
  retry?: RetryOptions | false;
  /** Vector size. Default 768, the size of the `chunks.embedding` column. */
  dimensions?: number;
}

/** Builds the embedding model that goes with `config`'s provider, paced and retried. */
export function createEmbedder(
  config: LLMConfig,
  options: CreateEmbedderOptions = {},
): EmbeddingProvider {
  const dimensions = options.dimensions ?? DEFAULT_EMBEDDING_DIMENSIONS;
  const base =
    config.provider === "gemini"
      ? createGeminiEmbedder({ apiKey: config.apiKey, model: config.embeddingModel, dimensions })
      : createOllamaEmbedder({ host: config.host, model: config.embeddingModel, dimensions });
  const acquire =
    config.provider === "gemini"
      ? createRateLimiter({ requestsPerMinute: GEMINI_EMBEDDING_RPM })
      : async () => {};

  return {
    id: base.id,
    model: base.model,
    dimensions: base.dimensions,
    embed(texts, task) {
      const call = async () => {
        await acquire();
        return base.embed(texts, task);
      };
      return options.retry === false ? call() : retryCall(call, options.retry);
    },
  };
}

/** Shortcut: read the environment and build that embedder. */
export function embedderFromEnv(
  provider?: ProviderId,
  options?: CreateEmbedderOptions,
  env: Record<string, string | undefined> = process.env,
): EmbeddingProvider {
  return createEmbedder(loadLLMConfig(env, provider), options);
}
