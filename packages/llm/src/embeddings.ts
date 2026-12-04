/**
 * Text embeddings for retrieval (RAG). Kept apart from LLMProvider: embedding models have their
 * own names and quotas, and only one operation matters: turn texts into vectors.
 *
 * Retrieval is asymmetric. Passages are embedded once, when they're indexed ("document"); the
 * search text is embedded per search ("query"). Both providers embed the two differently, which
 * measurably improves which passages come back.
 */
import type { ProviderId } from "./types";

export type EmbeddingTask = "document" | "query";

export interface EmbeddingProvider {
  readonly id: ProviderId;
  /** Vectors from different models aren't comparable, so stored vectors record this. */
  readonly model: string;
  readonly dimensions: number;
  /** One unit-length vector per text, in the same order. */
  embed(texts: string[], task: EmbeddingTask): Promise<number[][]>;
}

/**
 * 768 fits both providers (Ollama's nomic-embed-text is natively 768; Gemini shortens its
 * vectors to any size) and matches the `chunks.embedding` column.
 */
export const DEFAULT_EMBEDDING_DIMENSIONS = 768;

/** Scales a vector to length 1, so cosine similarity is a plain dot product. */
export function normalizeVector(vector: number[]): number[] {
  const length = Math.sqrt(vector.reduce((sum, x) => sum + x * x, 0));
  return length === 0 ? vector : vector.map((x) => x / length);
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length) throw new Error(`Vector sizes differ: ${a.length} vs ${b.length}.`);
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i]! * b[i]!;
    normA += a[i]! * a[i]!;
    normB += b[i]! * b[i]!;
  }
  return normA === 0 || normB === 0 ? 0 : dot / Math.sqrt(normA * normB);
}

/** Splits a list into batches of at most `size`. */
export function batches<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
