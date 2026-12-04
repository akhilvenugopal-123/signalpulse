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
  DEFAULT_GEMINI_RPM,
  DEFAULT_MODELS,
  DEFAULT_OLLAMA_CONTEXT_LENGTH,
  DEFAULT_OLLAMA_HOST,
  loadLLMConfig,
  type LLMConfig,
} from "./config";
export { backoffDelay, withRetry, type RetryOptions } from "./retry";
export { withRateLimit, type RateLimitOptions } from "./rate-limit";
export {
  generateObject,
  portableJsonSchema,
  toJsonSchema,
  type GenerateObjectOptions,
  type GenerateObjectResult,
} from "./structured";
export { createProvider, providerFromEnv, type CreateProviderOptions } from "./create";
export { createGeminiProvider, type GeminiSettings } from "./providers/gemini";
export { createOllamaProvider, type OllamaSettings } from "./providers/ollama";
