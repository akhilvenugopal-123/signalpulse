/**
 * Record and replay: run the app once against a real model and record every answer, then replay
 * those answers later with no model, no key and no network. Two uses:
 *
 * - CI runs the eval on every pull request by replaying a recorded run through the real pipeline.
 *   Any change to the code around the model (parsing, grounding, scoring, routing) is tested
 *   for free. A change to a prompt makes the replay miss, which says the recording is stale.
 * - The hosted demo can replay a run without spending free-tier quota.
 *
 * Each request is keyed by a hash of everything the model would see (role, system prompt,
 * messages, schema, tools, settings), so parallel agents can ask in any order. The same request
 * asked twice gets the recorded answers in the order they were recorded.
 */
import type { EmbeddingProvider, EmbeddingTask } from "./embeddings";
import type {
  CompletionRequest,
  CompletionResult,
  LLMProvider,
  ModelRole,
  ProviderId,
} from "./types";

export interface Cassette {
  version: 1;
  provider: ProviderId;
  models: Record<ModelRole, string>;
  embedding?: { model: string; dimensions: number };
  recordedAt: string;
  /** Request hash -> the answers, in the order they were given. */
  completions: Record<string, CompletionResult[]>;
  /**
   * (task, text) hash -> vector. Kept per text, not per batch, so it doesn't matter how texts are
   * grouped into calls (a database that already has some vectors embeds fewer of them).
   */
  embeddings: Record<string, number[]>;
}

export function emptyCassette(provider: LLMProvider, embedder?: EmbeddingProvider): Cassette {
  return {
    version: 1,
    provider: provider.id,
    models: { fast: provider.modelFor("fast"), strong: provider.modelFor("strong") },
    ...(embedder && { embedding: { model: embedder.model, dimensions: embedder.dimensions } }),
    recordedAt: new Date().toISOString(),
    completions: {},
    embeddings: {},
  };
}

/** JSON with object keys sorted, so the same request always hashes the same. */
function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : v,
  );
}

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Buffer.from(digest).toString("hex");
}

/** What identifies a request: everything the model sees, nothing about how it's sent. */
export function completionKey(request: CompletionRequest): Promise<string> {
  const { signal: _signal, ...seen } = request;
  return sha256(canonicalJson(seen));
}

export function embeddingKey(text: string, task: EmbeddingTask): Promise<string> {
  return sha256(canonicalJson({ task, text }));
}

/** Wraps a real provider and records each successful answer. Failed calls aren't recorded. */
export function recordingProvider(provider: LLMProvider, cassette: Cassette): LLMProvider {
  return {
    id: provider.id,
    modelFor: (role) => provider.modelFor(role),
    async complete(request) {
      const key = await completionKey(request);
      const result = await provider.complete(request);
      (cassette.completions[key] ??= []).push(result);
      return result;
    },
  };
}

export function recordingEmbedder(
  embedder: EmbeddingProvider,
  cassette: Cassette,
): EmbeddingProvider {
  return {
    id: embedder.id,
    model: embedder.model,
    dimensions: embedder.dimensions,
    async embed(texts, task) {
      const vectors = await embedder.embed(texts, task);
      const keys = await Promise.all(texts.map((text) => embeddingKey(text, task)));
      keys.forEach((key, i) => (cassette.embeddings[key] = vectors[i]!));
      return vectors;
    },
  };
}

/** A request the recording has no answer for: a prompt changed, or the code asks something new. */
export class ReplayMissError extends Error {
  constructor(what: string, detail: string) {
    super(
      `No recorded answer for this ${what} (${detail}). A prompt or the request changed since the ` +
        "recording was made; record it again with a live model.",
    );
    this.name = "ReplayMissError";
  }
}

function describe(request: CompletionRequest): string {
  const last = request.messages.at(-1);
  const text = last && "content" in last ? last.content : "";
  const firstLine = (request.system ?? "").split("\n")[0]!.slice(0, 80);
  return `${request.role} model, system "${firstLine}", ${request.messages.length} message(s), last: "${text.slice(0, 80)}"`;
}

export interface ReplayProvider extends LLMProvider {
  /** Requests that found no answer, for reporting. */
  readonly misses: string[];
}

export interface ReplayOptions {
  /**
   * Wait as long as the model took when it was recorded, divided by this (2 = twice as fast),
   * so a live view shows the run unfold. Default: answer at once.
   */
  speed?: number;
  /**
   * When a request has been asked more times than it was recorded, start its answers over
   * instead of missing. For a provider shared by many runs (the hosted demo); the eval keeps
   * the default, so an extra call shows up as a miss.
   */
  cycle?: boolean;
}

function wait(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal!.reason);
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/** Answers from a recording only. Never calls a model. */
export function replayProvider(cassette: Cassette, options: ReplayOptions = {}): ReplayProvider {
  const served = new Map<string, number>();
  const misses: string[] = [];
  return {
    id: cassette.provider,
    misses,
    modelFor: (role) => cassette.models[role],
    async complete(request) {
      const key = await completionKey(request);
      const answers = cassette.completions[key];
      let index = served.get(key) ?? 0;
      if (options.cycle && answers && index >= answers.length) index = 0;
      const answer = answers?.[index];
      if (!answer) {
        const detail = answers
          ? `asked ${index + 1} times, recorded ${answers.length}`
          : describe(request);
        misses.push(detail);
        throw new ReplayMissError("model request", detail);
      }
      served.set(key, index + 1);
      const started = performance.now();
      if (options.speed) await wait(answer.latencyMs / options.speed, request.signal);
      return { ...structuredClone(answer), latencyMs: Math.round(performance.now() - started) };
    },
  };
}

export function replayEmbedder(cassette: Cassette): EmbeddingProvider {
  if (!cassette.embedding) throw new Error("This recording has no embeddings.");
  return {
    id: cassette.provider,
    model: cassette.embedding.model,
    dimensions: cassette.embedding.dimensions,
    async embed(texts, task) {
      return Promise.all(
        texts.map(async (text) => {
          const vector = cassette.embeddings[await embeddingKey(text, task)];
          if (!vector)
            throw new ReplayMissError("embedding", `${task} text "${text.slice(0, 60)}"`);
          return [...vector];
        }),
      );
    },
  };
}

/** Checks a parsed JSON file is a cassette this version understands. */
export function parseCassette(value: unknown): Cassette {
  const c = value as Partial<Cassette> | null;
  if (
    !c ||
    c.version !== 1 ||
    typeof c.completions !== "object" ||
    typeof c.embeddings !== "object"
  ) {
    throw new Error("Not a SignalPulse recording (version 1).");
  }
  return c as Cassette;
}
