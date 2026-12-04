import { isProviderId, PROVIDER_IDS, type ModelRole, type ProviderId } from "./types";

/**
 * Default model per provider and role. Override any of them in .env.
 *
 * Gemini: checked against the Gemini API models page on 2026-12-02. Flash-Lite has the most
 * generous free-tier daily quota, so it does the frequent "fast" work. Run `pnpm llm:models` to
 * see what your key can use.
 * Ollama: qwen3:4b (2.5 GB) runs on a 16 GB laptop's CPU and handles JSON and tool calls well.
 */
export const DEFAULT_MODELS: Record<ProviderId, Record<ModelRole, string>> = {
  gemini: { fast: "gemini-3.5-flash-lite", strong: "gemini-3.8-flash" },
  ollama: { fast: "qwen3:4b", strong: "qwen3:4b" },
};

/**
 * Embedding model per provider. gemini-embedding-001 embeds a whole batch in one request (one
 * vector per text), which keeps indexing to a single call on the free tier. nomic-embed-text is
 * 274 MB and natively 768-dimensional.
 */
export const DEFAULT_EMBEDDING_MODELS: Record<ProviderId, string> = {
  gemini: "gemini-embedding-001",
  ollama: "nomic-embed-text",
};

export const DEFAULT_OLLAMA_HOST = "http://127.0.0.1:11434";

/**
 * 16k tokens fits a research agent's conversation (several pages of text plus tool calls).
 * qwen3:4b supports 32k; each extra 8k costs roughly 1 GB of RAM.
 */
export const DEFAULT_OLLAMA_CONTEXT_LENGTH = 16_384;

/**
 * Requests per minute the Gemini adapter allows itself. The free tier's limit is per model and
 * around 15 RPM for Flash-Lite; staying just under it means parallel agents wait their turn
 * instead of failing with 429s. Override with GEMINI_RPM (e.g. on a paid key).
 */
export const DEFAULT_GEMINI_RPM = 14;

export type LLMConfig =
  | {
      provider: "gemini";
      apiKey: string;
      models: Record<ModelRole, string>;
      embeddingModel: string;
      requestsPerMinute: number;
    }
  | {
      provider: "ollama";
      host: string;
      models: Record<ModelRole, string>;
      embeddingModel: string;
      contextLength: number;
    };

type Env = Record<string, string | undefined>;

function value(env: Env, name: string): string | undefined {
  const raw = env[name]?.trim();
  return raw ? raw : undefined;
}

/**
 * Reads the provider settings from environment variables:
 *
 *   LLM_PROVIDER         gemini | ollama. Default: gemini when GEMINI_API_KEY is set, else ollama.
 *   GEMINI_API_KEY       personal Google AI Studio key
 *   GEMINI_MODEL_FAST    / GEMINI_MODEL_STRONG
 *   GEMINI_RPM           requests per minute to allow, default 14
 *   GEMINI_EMBEDDING_MODEL  default gemini-embedding-001
 *   OLLAMA_HOST          default http://127.0.0.1:11434
 *   OLLAMA_MODEL_FAST    / OLLAMA_MODEL_STRONG
 *   OLLAMA_EMBEDDING_MODEL  default nomic-embed-text
 *   OLLAMA_NUM_CTX       context window in tokens, default 16384
 *
 * `provider` overrides LLM_PROVIDER, e.g. for a --provider flag.
 */
export function loadLLMConfig(env: Env = process.env, provider?: ProviderId): LLMConfig {
  const requested = provider ?? value(env, "LLM_PROVIDER");
  if (requested !== undefined && !isProviderId(requested)) {
    throw new Error(`LLM_PROVIDER must be one of ${PROVIDER_IDS.join(", ")}; got "${requested}".`);
  }
  const chosen: ProviderId = requested ?? (value(env, "GEMINI_API_KEY") ? "gemini" : "ollama");

  if (chosen === "gemini") {
    const apiKey = value(env, "GEMINI_API_KEY");
    if (!apiKey) {
      throw new Error(
        "GEMINI_API_KEY is not set. Create a key with your personal Google account at " +
          "https://aistudio.google.com/apikey and add GEMINI_API_KEY=... to .env at the repo root.",
      );
    }
    const rpm = value(env, "GEMINI_RPM");
    const requestsPerMinute = rpm === undefined ? DEFAULT_GEMINI_RPM : Number(rpm);
    if (!Number.isFinite(requestsPerMinute) || requestsPerMinute < 1) {
      throw new Error(
        `GEMINI_RPM must be a number of requests per minute, at least 1; got "${rpm}".`,
      );
    }
    return {
      provider: "gemini",
      apiKey,
      requestsPerMinute,
      models: {
        fast: value(env, "GEMINI_MODEL_FAST") ?? DEFAULT_MODELS.gemini.fast,
        strong: value(env, "GEMINI_MODEL_STRONG") ?? DEFAULT_MODELS.gemini.strong,
      },
      embeddingModel: value(env, "GEMINI_EMBEDDING_MODEL") ?? DEFAULT_EMBEDDING_MODELS.gemini,
    };
  }

  const numCtx = value(env, "OLLAMA_NUM_CTX");
  const contextLength = numCtx === undefined ? DEFAULT_OLLAMA_CONTEXT_LENGTH : Number(numCtx);
  if (!Number.isInteger(contextLength) || contextLength < 2048) {
    throw new Error(
      `OLLAMA_NUM_CTX must be a whole number of tokens, at least 2048; got "${numCtx}".`,
    );
  }

  return {
    provider: "ollama",
    host: value(env, "OLLAMA_HOST") ?? DEFAULT_OLLAMA_HOST,
    models: {
      fast: value(env, "OLLAMA_MODEL_FAST") ?? DEFAULT_MODELS.ollama.fast,
      strong: value(env, "OLLAMA_MODEL_STRONG") ?? DEFAULT_MODELS.ollama.strong,
    },
    embeddingModel: value(env, "OLLAMA_EMBEDDING_MODEL") ?? DEFAULT_EMBEDDING_MODELS.ollama,
    contextLength,
  };
}
