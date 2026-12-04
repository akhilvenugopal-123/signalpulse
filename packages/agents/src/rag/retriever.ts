/**
 * Case study retrieval, the "R" in RAG:
 *
 *   query ─┬─► keyword search (top 20 chunks) ─┐
 *          └─► vector search  (top 20 chunks) ─┴─► rank fusion ─► top 5 stories ─► rerank ─► top 3
 *
 * Keyword search finds exact terms (ISO 27001, Frankfurt); vector search finds meaning when the
 * words differ ("store chain" vs "retail chain"). Fusion keeps what either finds; the reranker
 * then reads the few best candidates closely. Each step's ranks are kept in the result, so the
 * UI and the eval can show why a story was picked.
 *
 * The copywriter gets whole case studies (all chunks), not just the chunk that matched: search
 * small, read big. Case studies are short enough to give the model the full story.
 */
import type { EmbeddingProvider, LLMProvider, TokenUsage } from "@signalpulse/llm";
import { startObservation } from "@langfuse/tracing";

import { fuseByCaseStudy, reciprocalRankFusion, type SearchMethod } from "./fusion";
import { rerankCaseStudies } from "./rerank";
import type { CaseStudyDocument, ChunkHit, SearchStore } from "./store";

export type RetrievalMode = "keyword" | "vector" | "hybrid";

export interface RetrieveOptions {
  /** Default "hybrid". The others exist for the eval's comparison. */
  mode?: RetrievalMode;
  /** Use the LLM reranker. Default true when the retriever has a provider. */
  rerank?: boolean;
  /** Chunks each search method returns. Default 20. */
  candidates?: number;
  /** Case studies the reranker reads. Default 5. */
  rerankTop?: number;
  /** Case studies returned. Default 3. */
  k?: number;
  /** A precomputed query embedding (the eval embeds all its queries in one request). */
  queryEmbedding?: number[];
}

export interface RetrievedCaseStudy extends CaseStudyDocument {
  /** Final position, 1-based. */
  rank: number;
  /** Position after rank fusion, before reranking. */
  fusedRank: number;
  /** Best chunk's rank in each search method that found it. */
  methodRanks: Partial<Record<SearchMethod, number>>;
  /** The chunk that matched best. */
  matched: string;
  rerankScore?: number;
  rerankReason?: string;
}

export interface RetrievalResult {
  query: string;
  mode: RetrievalMode;
  reranked: boolean;
  /** Why reranking was skipped, when it failed (the fused order was used instead). */
  rerankError?: string;
  caseStudies: RetrievedCaseStudy[];
  /** Every case study the search methods found, in fused order (slug and ranks). */
  considered: {
    slug: string;
    fusedRank: number;
    methodRanks: Partial<Record<SearchMethod, number>>;
  }[];
  usage: TokenUsage;
  latencyMs: number;
}

export interface CaseStudyRetriever {
  retrieve(query: string, options?: RetrieveOptions): Promise<RetrievalResult>;
}

export function createCaseStudyRetriever(deps: {
  store: SearchStore;
  embedder: EmbeddingProvider;
  /** For the reranker; without one, results are the fused order. */
  provider?: LLMProvider;
}): CaseStudyRetriever {
  const { store, embedder, provider } = deps;
  if (store.embeddingModel !== embedder.model) {
    throw new Error(
      `The index holds ${store.embeddingModel} vectors but the embedder is ${embedder.model}; ` +
        "vectors from different models can't be compared. Re-index with `pnpm rag index`.",
    );
  }

  return {
    async retrieve(query, options = {}) {
      const started = performance.now();
      const mode = options.mode ?? "hybrid";
      const candidates = options.candidates ?? 20;
      const k = options.k ?? 3;
      const useRerank = (options.rerank ?? true) && provider !== undefined;
      const rerankTop = Math.max(options.rerankTop ?? 5, k);

      const lists: Partial<Record<SearchMethod, ChunkHit[]>> = {};
      if (mode !== "vector") lists.keyword = await store.keyword(query, candidates);
      if (mode !== "keyword") {
        const embedding = options.queryEmbedding ?? (await embedder.embed([query], "query"))[0]!;
        lists.vector = await store.vector(embedding, candidates);
      }
      const fused = fuseByCaseStudy(reciprocalRankFusion(lists));
      const considered = fused.map((study, i) => ({
        slug: study.slug,
        fusedRank: i + 1,
        methodRanks: study.ranks,
      }));

      const shortlist = fused.slice(0, useRerank ? rerankTop : k);
      const documents = await store.documents(shortlist.map((s) => s.slug));
      let usage: TokenUsage = { inputTokens: 0, outputTokens: 0 };
      let ranked: RetrievedCaseStudy[] = shortlist.flatMap((study, i) => {
        const doc = documents.find((d) => d.slug === study.slug);
        return doc
          ? [
              {
                ...doc,
                rank: i + 1,
                fusedRank: i + 1,
                methodRanks: study.ranks,
                matched: study.matched,
              },
            ]
          : [];
      });

      let rerankError: string | undefined;
      if (useRerank && ranked.length > 1) {
        try {
          const reranked = await rerankCaseStudies(provider!, query, ranked);
          usage = reranked.usage;
          ranked = ranked
            .map((study) => {
              const score = reranked.scores.get(study.slug);
              return score
                ? { ...study, rerankScore: score.score, rerankReason: score.reason }
                : study;
            })
            // Unscored stories sink; ties keep the fused order.
            .sort(
              (a, b) => (b.rerankScore ?? -1) - (a.rerankScore ?? -1) || a.fusedRank - b.fusedRank,
            )
            .map((study, i) => ({ ...study, rank: i + 1 }));
        } catch (error) {
          // Graceful degradation: the fused order is a good answer on its own, so a busy or
          // failing reranker costs some precision, not the whole email.
          rerankError = error instanceof Error ? error.message : String(error);
        }
      }

      const result: RetrievalResult = {
        query,
        mode,
        reranked: useRerank && ranked.length > 1 && rerankError === undefined,
        ...(rerankError && { rerankError }),
        caseStudies: ranked.slice(0, k),
        considered,
        usage,
        latencyMs: Math.round(performance.now() - started),
      };
      startObservation(
        "retrieve case studies",
        {
          input: { query, mode, rerank: result.reranked },
          output: result.caseStudies.map((s) => ({
            slug: s.slug,
            rank: s.rank,
            fusedRank: s.fusedRank,
            methodRanks: s.methodRanks,
            rerankScore: s.rerankScore,
          })),
        },
        { asType: "retriever" },
      ).end();
      return result;
    },
  };
}
