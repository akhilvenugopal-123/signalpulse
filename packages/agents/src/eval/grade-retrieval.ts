/**
 * Retrieval eval: runs every retrieval answer key (sandbox retrievalQueries) through four setups
 * and scores each, so the value of each stage shows up as numbers:
 *
 *   keyword only · vector only · hybrid (rank fusion) · hybrid + rerank (what the app uses)
 *
 * - hit@1: the best case study came first.
 * - recall@3: share of the relevant case studies in the top 3 (what the copywriter sees).
 * - MRR: mean reciprocal rank of the first relevant one (1 = always first, 0.5 = always second).
 */
import type { RetrievalMode } from "../rag/retriever";

export interface RetrievalSetup {
  name: string;
  mode: RetrievalMode;
  rerank: boolean;
}

export const RETRIEVAL_SETUPS: readonly RetrievalSetup[] = [
  { name: "keyword", mode: "keyword", rerank: false },
  { name: "vector", mode: "vector", rerank: false },
  { name: "hybrid", mode: "hybrid", rerank: false },
  { name: "hybrid + rerank", mode: "hybrid", rerank: true },
];

/** Targets for the setup the app uses (hybrid + rerank). */
export const RETRIEVAL_TARGETS = { recallAt3: 1, mrr: 0.85 } as const;

export interface QueryOutcome {
  id: string;
  relevant: string[];
  /** Returned case study slugs, best first. */
  returned: string[];
}

export interface RetrievalScores {
  hitAt1: number;
  recallAt3: number;
  mrr: number;
}

export function scoreRetrieval(outcomes: QueryOutcome[]): RetrievalScores {
  if (outcomes.length === 0) return { hitAt1: 0, recallAt3: 0, mrr: 0 };
  let hits = 0;
  let recall = 0;
  let reciprocal = 0;
  for (const { relevant, returned } of outcomes) {
    if (relevant.includes(returned[0] ?? "")) hits++;
    const top3 = returned.slice(0, 3);
    recall += relevant.filter((slug) => top3.includes(slug)).length / relevant.length;
    const first = returned.findIndex((slug) => relevant.includes(slug));
    reciprocal += first === -1 ? 0 : 1 / (first + 1);
  }
  const n = outcomes.length;
  return { hitAt1: hits / n, recallAt3: recall / n, mrr: reciprocal / n };
}

/** Targets the app's setup missed. Empty means the retrieval eval passed. */
export function retrievalFailures(scores: RetrievalScores): string[] {
  const failures: string[] = [];
  if (scores.recallAt3 < RETRIEVAL_TARGETS.recallAt3) {
    failures.push(
      `recall@3: ${scores.recallAt3.toFixed(2)} (target >= ${RETRIEVAL_TARGETS.recallAt3})`,
    );
  }
  if (scores.mrr < RETRIEVAL_TARGETS.mrr) {
    failures.push(`MRR: ${scores.mrr.toFixed(2)} (target >= ${RETRIEVAL_TARGETS.mrr})`);
  }
  return failures;
}
