export const PROVIDER_IDS = ["gemini", "ollama"] as const;
export type ProviderId = (typeof PROVIDER_IDS)[number];

export function isProviderId(value: string): value is ProviderId {
  return (PROVIDER_IDS as readonly string[]).includes(value);
}

/** "fast" = router, classifier, judge, workers. "strong" = supervisor, copywriter. */
export const MODEL_ROLES = ["fast", "strong"] as const;
export type ModelRole = (typeof MODEL_ROLES)[number];

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

/** A JSON Schema object. Gemini and Ollama each support a subset; keep schemas simple. */
export type JsonSchema = Record<string, unknown>;

export interface CompletionRequest {
  /** Which configured model to use. */
  role: ModelRole;
  system?: string;
  messages: ChatMessage[];
  /** When set, the provider constrains the reply to JSON matching this schema. */
  jsonSchema?: JsonSchema;
  temperature?: number;
  maxOutputTokens?: number;
  /** Cancels the request (Gemini only; ollama-js has no per-request abort). */
  signal?: AbortSignal;
}

export interface TokenUsage {
  inputTokens: number;
  /** Includes any thinking tokens the model spent. */
  outputTokens: number;
}

export interface CompletionResult {
  text: string;
  provider: ProviderId;
  model: string;
  usage: TokenUsage;
  latencyMs: number;
}

/**
 * The one interface the rest of the app codes against. Each adapter (Gemini, Ollama, the test
 * fake) turns a CompletionRequest into its SDK's call and its SDK's errors into LLMError.
 */
export interface LLMProvider {
  readonly id: ProviderId;
  modelFor(role: ModelRole): string;
  complete(request: CompletionRequest): Promise<CompletionResult>;
}

export function addUsage(a: TokenUsage, b: TokenUsage): TokenUsage {
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
  };
}
