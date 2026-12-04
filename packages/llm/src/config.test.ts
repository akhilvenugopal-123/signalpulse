import { describe, expect, it } from "vitest";

import {
  DEFAULT_EMBEDDING_MODELS,
  DEFAULT_GEMINI_RPM,
  DEFAULT_MODELS,
  DEFAULT_OLLAMA_CONTEXT_LENGTH,
  DEFAULT_OLLAMA_HOST,
  loadLLMConfig,
} from "./config";

describe("loadLLMConfig", () => {
  it("uses Ollama with defaults when nothing is set", () => {
    expect(loadLLMConfig({})).toEqual({
      provider: "ollama",
      host: DEFAULT_OLLAMA_HOST,
      models: DEFAULT_MODELS.ollama,
      embeddingModel: DEFAULT_EMBEDDING_MODELS.ollama,
      contextLength: DEFAULT_OLLAMA_CONTEXT_LENGTH,
    });
  });

  it("uses Gemini when a key is set and no provider is chosen", () => {
    expect(loadLLMConfig({ GEMINI_API_KEY: "test-key" })).toEqual({
      provider: "gemini",
      apiKey: "test-key",
      models: DEFAULT_MODELS.gemini,
      embeddingModel: DEFAULT_EMBEDDING_MODELS.gemini,
      requestsPerMinute: DEFAULT_GEMINI_RPM,
    });
  });

  it("reads the embedding model override", () => {
    const config = loadLLMConfig({
      GEMINI_API_KEY: "test-key",
      GEMINI_EMBEDDING_MODEL: "gemini-embedding-2",
    });
    expect(config.embeddingModel).toBe("gemini-embedding-2");
  });

  it("lets LLM_PROVIDER, then the explicit argument, pick the provider", () => {
    const env = { GEMINI_API_KEY: "test-key", LLM_PROVIDER: "ollama" };
    expect(loadLLMConfig(env).provider).toBe("ollama");
    expect(loadLLMConfig(env, "gemini").provider).toBe("gemini");
  });

  it("explains where to get a key when Gemini is chosen without one", () => {
    expect(() => loadLLMConfig({ LLM_PROVIDER: "gemini" })).toThrow(/aistudio\.google\.com/);
  });

  it("rejects an unknown provider", () => {
    expect(() => loadLLMConfig({ LLM_PROVIDER: "openai" })).toThrow(/gemini, ollama/);
  });

  it("reads model and host overrides, ignoring blank values", () => {
    const config = loadLLMConfig({
      LLM_PROVIDER: "ollama",
      OLLAMA_HOST: "http://gpu-box:11434",
      OLLAMA_MODEL_FAST: "qwen3:1.7b",
      OLLAMA_MODEL_STRONG: "  ",
      OLLAMA_NUM_CTX: "32768",
    });
    expect(config).toEqual({
      provider: "ollama",
      host: "http://gpu-box:11434",
      models: { fast: "qwen3:1.7b", strong: DEFAULT_MODELS.ollama.strong },
      embeddingModel: DEFAULT_EMBEDDING_MODELS.ollama,
      contextLength: 32_768,
    });
  });

  it("rejects a context length that isn't a usable number of tokens", () => {
    expect(() => loadLLMConfig({ OLLAMA_NUM_CTX: "lots" })).toThrow(/OLLAMA_NUM_CTX/);
    expect(() => loadLLMConfig({ OLLAMA_NUM_CTX: "512" })).toThrow(/at least 2048/);
  });
});
