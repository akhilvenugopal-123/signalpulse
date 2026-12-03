export const PROVIDER_IDS = ["gemini", "ollama"] as const;
export type ProviderId = (typeof PROVIDER_IDS)[number];

export function isProviderId(value: string): value is ProviderId {
  return (PROVIDER_IDS as readonly string[]).includes(value);
}

/** "fast" = router, classifier, judge, workers. "strong" = supervisor, copywriter. */
export const MODEL_ROLES = ["fast", "strong"] as const;
export type ModelRole = (typeof MODEL_ROLES)[number];

/** A JSON Schema object. Gemini and Ollama each support a subset; keep schemas simple. */
export type JsonSchema = Record<string, unknown>;

/** A function the model may call (native tool calling on both providers). */
export interface ToolDefinition {
  name: string;
  description: string;
  /** JSON Schema for the arguments object. */
  parameters: JsonSchema;
}

/** One function call the model asked for. */
export interface ToolCall {
  /** Matches the call to its result. Generated (see localToolCallId) when the provider has none. */
  id: string;
  name: string;
  args: Record<string, unknown>;
}

const LOCAL_ID_PREFIX = "local_";

/** An id for a call the provider didn't number. Never sent back to the provider. */
export function localToolCallId(): string {
  return `${LOCAL_ID_PREFIX}${crypto.randomUUID().slice(0, 8)}`;
}

export function isLocalToolCallId(id: string): boolean {
  return id.startsWith(LOCAL_ID_PREFIX);
}

export interface UserMessage {
  role: "user";
  content: string;
}

export interface AssistantMessage {
  role: "assistant";
  /** Empty when the turn only calls tools. */
  content: string;
  toolCalls?: ToolCall[];
  /**
   * The provider's own record of this turn, replayed as-is on the next request. Gemini needs it:
   * its function calls carry thought signatures that must come back unchanged.
   */
  providerData?: unknown;
}

/** The result of one tool call, sent back to the model. */
export interface ToolMessage {
  role: "tool";
  toolCallId: string;
  name: string;
  content: string;
  isError?: boolean;
}

export type ChatMessage = UserMessage | AssistantMessage | ToolMessage;

/** "auto": the model decides. "required": it must call a tool. "none": it must not. */
export type ToolChoice = "auto" | "required" | "none";

export interface CompletionRequest {
  /** Which configured model to use. */
  role: ModelRole;
  system?: string;
  messages: ChatMessage[];
  /** When set, the provider constrains the reply to JSON matching this schema. */
  jsonSchema?: JsonSchema;
  /** Functions the model may call. Don't combine with jsonSchema. */
  tools?: ToolDefinition[];
  /** Default "auto". Ollama has no equivalent setting and always behaves as "auto". */
  toolChoice?: ToolChoice;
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
  /** Empty when the model only called tools. */
  text: string;
  /** Function calls the model asked for, in order. Empty when it just answered. */
  toolCalls: ToolCall[];
  /** Put on the AssistantMessage for this turn (see AssistantMessage.providerData). */
  providerData?: unknown;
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
