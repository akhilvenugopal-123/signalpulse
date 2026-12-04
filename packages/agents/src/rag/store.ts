/**
 * Where case study chunks are searched. Retrieval logic (fusion, reranking) is written against
 * this interface, so it runs the same over Postgres (pg-store.ts: full-text search + pgvector)
 * and over memory (below: BM25 + cosine similarity), which the tests and the eval use.
 */
import { cosineSimilarity, type EmbeddingProvider } from "@signalpulse/llm";
import type { SellerCaseStudy } from "@signalpulse/sandbox";

import { chunkCaseStudy } from "./chunk";

/** One chunk a search method returned, best first. */
export interface ChunkHit {
  chunkId: string;
  /** The case study it belongs to. */
  slug: string;
  ordinal: number;
  content: string;
  /** The method's own score: keyword rank or cosine similarity. Only the order is compared. */
  score: number;
}

/** A whole case study, as the copywriter receives it. */
export interface CaseStudyDocument {
  slug: string;
  title: string;
  customerName: string;
  industry: string;
  /** All of its chunks, in order. */
  passages: string[];
}

export interface SearchStore {
  /** Which embedding model the stored vectors come from; queries must use the same one. */
  readonly embeddingModel: string;
  keyword(query: string, limit: number): Promise<ChunkHit[]>;
  vector(embedding: number[], limit: number): Promise<ChunkHit[]>;
  documents(slugs: string[]): Promise<CaseStudyDocument[]>;
}

/**
 * Search terms for an OR-style keyword search. Only letters and digits survive, so a query can't
 * inject full-text operators; "or"/"and" are dropped because the query syntax would treat them
 * as operators.
 */
export function keywordTerms(query: string, max = 40): string[] {
  const words = query.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  return [...new Set(words.filter((w) => w !== "or" && w !== "and"))].slice(0, max);
}

const STOPWORDS = new Set(
  (
    "a an the of to in on for with and or by from at as is are was were be been its it this that " +
    "their them they we our you your has have had not no but into over after before than then so"
  ).split(" "),
);

function tokens(text: string): string[] {
  return (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => !STOPWORDS.has(w));
}

interface MemoryChunk {
  chunkId: string;
  slug: string;
  ordinal: number;
  content: string;
  tokens: string[];
  embedding: number[];
}

/**
 * An in-memory store: BM25 for keywords (the classic search-engine ranking: rare words count
 * more, repeated words saturate, long chunks are penalized) and cosine similarity for vectors.
 */
export async function createMemoryStore(
  studies: readonly SellerCaseStudy[],
  embedder: EmbeddingProvider,
): Promise<SearchStore> {
  const pending = studies.flatMap((study) =>
    chunkCaseStudy(study).map((chunk) => ({ study, ...chunk })),
  );
  const embeddings = await embedder.embed(
    pending.map((p) => p.content),
    "document",
  );
  const chunks: MemoryChunk[] = pending.map((p, i) => ({
    chunkId: `${p.study.slug}#${p.ordinal}`,
    slug: p.study.slug,
    ordinal: p.ordinal,
    content: p.content,
    tokens: tokens(p.content),
    embedding: embeddings[i]!,
  }));

  const avgLength = chunks.reduce((sum, c) => sum + c.tokens.length, 0) / chunks.length;
  const docFreq = new Map<string, number>();
  for (const chunk of chunks) {
    for (const term of new Set(chunk.tokens)) docFreq.set(term, (docFreq.get(term) ?? 0) + 1);
  }
  const hit = (chunk: MemoryChunk, score: number): ChunkHit => ({
    chunkId: chunk.chunkId,
    slug: chunk.slug,
    ordinal: chunk.ordinal,
    content: chunk.content,
    score,
  });

  return {
    embeddingModel: embedder.model,

    async keyword(query, limit) {
      const terms = [...new Set(tokens(query))];
      const k1 = 1.2;
      const b = 0.75;
      return chunks
        .map((chunk) => {
          let score = 0;
          for (const term of terms) {
            const tf = chunk.tokens.filter((t) => t === term).length;
            if (tf === 0) continue;
            const df = docFreq.get(term) ?? 0;
            const idf = Math.log(1 + (chunks.length - df + 0.5) / (df + 0.5));
            score +=
              (idf * tf * (k1 + 1)) / (tf + k1 * (1 - b + (b * chunk.tokens.length) / avgLength));
          }
          return hit(chunk, score);
        })
        .filter((h) => h.score > 0)
        .sort((a, b2) => b2.score - a.score || a.chunkId.localeCompare(b2.chunkId))
        .slice(0, limit);
    },

    async vector(embedding, limit) {
      return chunks
        .map((chunk) => hit(chunk, cosineSimilarity(embedding, chunk.embedding)))
        .sort((a, b) => b.score - a.score || a.chunkId.localeCompare(b.chunkId))
        .slice(0, limit);
    },

    async documents(slugs) {
      return slugs.flatMap((slug) => {
        const study = studies.find((s) => s.slug === slug);
        if (!study) return [];
        return [
          {
            slug,
            title: study.title,
            customerName: study.customerName,
            industry: study.industry,
            passages: chunks
              .filter((c) => c.slug === slug)
              .sort((a, b) => a.ordinal - b.ordinal)
              .map((c) => c.content),
          },
        ];
      });
    },
  };
}
