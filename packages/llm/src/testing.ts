/**
 * A scripted provider for unit tests: no network, no keys, fully repeatable. Import it from
 * "@signalpulse/llm/testing" so it never ships in app code.
 */
import { normalizeVector, type EmbeddingProvider, type EmbeddingTask } from "./embeddings";
import type {
  CompletionRequest,
  CompletionResult,
  LLMProvider,
  ModelRole,
  ToolCall,
} from "./types";

/** A scripted model turn: some text, some tool calls, or both. */
export interface FakeTurn {
  text?: string;
  toolCalls?: (Omit<ToolCall, "id"> & { id?: string })[];
}

/** A reply: text to return, a turn, an error to throw, or a function of the request. */
export type FakeReply =
  string | FakeTurn | Error | ((request: CompletionRequest) => string | FakeTurn);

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
  let callCount = 0;

  return {
    id: "ollama",
    calls,
    modelFor: (role) => models[role],
    async complete(request): Promise<CompletionResult> {
      calls.push(structuredClone({ ...request, signal: undefined }));
      const next = queue.shift();
      if (next === undefined) throw new Error("Fake provider ran out of scripted replies.");
      if (next instanceof Error) throw next;
      const reply = typeof next === "function" ? next(request) : next;
      const turn: FakeTurn = typeof reply === "string" ? { text: reply } : reply;
      return {
        text: turn.text ?? "",
        toolCalls: (turn.toolCalls ?? []).map((call) => ({
          id: call.id ?? `fake_call_${++callCount}`,
          name: call.name,
          args: call.args,
        })),
        provider: "ollama",
        model: models[request.role],
        usage: { inputTokens: 10, outputTokens: 5 },
        latencyMs: 1,
      };
    },
  };
}

export interface FakeEmbedder extends EmbeddingProvider {
  /** Every batch received, with its task. */
  readonly calls: { texts: string[]; task: EmbeddingTask }[];
}

/** 32-bit FNV-1a: a stable word -> number hash. */
function fnv1a(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * A deterministic embedder for tests: each word lands in a hashed dimension, so texts that share
 * words point the same way. That's keyword overlap, not meaning, but it ranks passages
 * repeatably without a model.
 */
export function createFakeEmbedder(dimensions = 768): FakeEmbedder {
  const calls: { texts: string[]; task: EmbeddingTask }[] = [];
  return {
    id: "ollama",
    model: "fake-embedding",
    dimensions,
    calls,
    async embed(texts, task) {
      calls.push({ texts: [...texts], task });
      return texts.map((text) => {
        const vector = new Array<number>(dimensions).fill(0);
        for (const word of text.toLowerCase().match(/[a-z0-9]{3,}/g) ?? []) {
          vector[fnv1a(word) % dimensions]! += 1;
        }
        return normalizeVector(vector);
      });
    },
  };
}
