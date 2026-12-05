/**
 * Provider-agnostic LLM layer.
 *
 * The rest of the app codes against LLMProvider and generateObject only. Adapters: Gemini (free
 * tier, for hosting) and Ollama (local, offline). Both get the same retries, error kinds and
 * schema-checked structured output.
 */
export * from "./types";
export { LLMError, isLLMError, type LLMErrorKind } from "./errors";
export {
  DEFAULT_EMBEDDING_MODELS,
  DEFAULT_GEMINI_RPM,
  DEFAULT_MODELS,
  DEFAULT_OLLAMA_CONTEXT_LENGTH,
  DEFAULT_OLLAMA_HOST,
  loadLLMConfig,
  type LLMConfig,
} from "./config";
export {
  DEFAULT_EMBEDDING_DIMENSIONS,
  cosineSimilarity,
  normalizeVector,
  type EmbeddingProvider,
  type EmbeddingTask,
} from "./embeddings";
export { backoffDelay, retryCall, withRetry, type RetryOptions } from "./retry";
export { createRateLimiter, withRateLimit, type RateLimitOptions } from "./rate-limit";
export { withModelFallback, type FallbackOptions } from "./fallback";
export {
  generateObject,
  portableJsonSchema,
  toJsonSchema,
  type GenerateObjectOptions,
  type GenerateObjectResult,
} from "./structured";
export {
  createEmbedder,
  createProvider,
  embedderFromEnv,
  providerFromEnv,
  type CreateEmbedderOptions,
  type CreateProviderOptions,
} from "./create";
export {
  createGeminiEmbedder,
  createGeminiProvider,
  type GeminiEmbeddingSettings,
  type GeminiSettings,
} from "./providers/gemini";
export {
  createOllamaEmbedder,
  createOllamaProvider,
  type OllamaEmbeddingSettings,
  type OllamaSettings,
} from "./providers/ollama";
export {
  completionKey,
  embeddingKey,
  emptyCassette,
  parseCassette,
  recordingEmbedder,
  recordingProvider,
  ReplayMissError,
  replayEmbedder,
  replayProvider,
  type Cassette,
  type ReplayOptions,
  type ReplayProvider,
} from "./replay";
