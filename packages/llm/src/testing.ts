/**
 * A scripted provider for unit tests: no network, no keys, fully repeatable. Import it from
 * "@signalpulse/llm/testing" so it never ships in app code.
 */
import type { CompletionRequest, CompletionResult, LLMProvider, ModelRole } from "./types";

/** A reply: text to return, an error to throw, or a function of the request. */
export type FakeReply = string | Error | ((request: CompletionRequest) => string);

export interface FakeProvider extends LLMProvider {
  /** Every request received, in order, so tests can check prompts and schemas. */
  readonly calls: CompletionRequest[];
}

export function createFakeProvider(
  replies: FakeReply[],
  models: Record<ModelRole, string> = { fast: "fake-fast", strong: "fake-strong" },
): FakeProvider {
  const queue = [...replies];
  const calls: CompletionRequest[] = [];

  return {
    id: "ollama",
    calls,
    modelFor: (role) => models[role],
    async complete(request): Promise<CompletionResult> {
      calls.push(structuredClone({ ...request, signal: undefined }));
      const next = queue.shift();
      if (next === undefined) throw new Error("Fake provider ran out of scripted replies.");
      if (next instanceof Error) throw next;
      const text = typeof next === "function" ? next(request) : next;
      return {
        text,
        provider: "ollama",
        model: models[request.role],
        usage: { inputTokens: 10, outputTokens: 5 },
        latencyMs: 1,
      };
    },
  };
}
