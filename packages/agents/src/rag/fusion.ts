/**
 * Reciprocal rank fusion (RRF): merges ranked lists from different search methods by rank alone.
 * Keyword scores and cosine similarities live on different scales and can't be added; ranks can.
 * Each list contributes 1 / (k + rank) for every item it returned, so an item near the top of
 * both lists beats one at the top of only one. k = 60 is the value from the original paper
 * (Cormack et al., 2009): large enough that a single first place doesn't dominate.
 */
import type { ChunkHit } from "./store";

export const RRF_K = 60;

export type SearchMethod = "keyword" | "vector";

export interface FusedChunk {
  chunkId: string;
  slug: string;
  ordinal: number;
  content: string;
  rrf: number;
  /** 1-based rank in each list that returned it. */
  ranks: Partial<Record<SearchMethod, number>>;
}

export function reciprocalRankFusion(
  lists: Partial<Record<SearchMethod, ChunkHit[]>>,
  k = RRF_K,
): FusedChunk[] {
  const fused = new Map<string, FusedChunk>();
  for (const [method, hits] of Object.entries(lists) as [SearchMethod, ChunkHit[]][]) {
    hits.forEach((hit, index) => {
      const rank = index + 1;
      const entry = fused.get(hit.chunkId) ?? {
        chunkId: hit.chunkId,
        slug: hit.slug,
        ordinal: hit.ordinal,
        content: hit.content,
        rrf: 0,
        ranks: {},
      };
      entry.rrf += 1 / (k + rank);
      entry.ranks[method] = rank;
      fused.set(hit.chunkId, entry);
    });
  }
  // Ties break on the passage (story, then position), not the database id, so the order is the
  // same in every database.
  return [...fused.values()].sort(
    (a, b) => b.rrf - a.rrf || a.slug.localeCompare(b.slug) || a.ordinal - b.ordinal,
  );
}

/** A case study's place in the fused ranking: its best chunk decides. */
export interface FusedCaseStudy {
  slug: string;
  rrf: number;
  /** Best (lowest) chunk rank per method. */
  ranks: Partial<Record<SearchMethod, number>>;
  /** Its highest-ranked chunk, which is what matched. */
  matched: string;
}

/**
 * Rolls chunks up to case studies, scored by their best chunk. Taking the max rather than the sum
 * keeps a long story with many loosely related paragraphs from outranking a short, exact one.
 */
export function fuseByCaseStudy(chunks: FusedChunk[]): FusedCaseStudy[] {
  const studies = new Map<string, FusedCaseStudy>();
  for (const chunk of chunks) {
    const study = studies.get(chunk.slug);
    if (!study) {
      studies.set(chunk.slug, {
        slug: chunk.slug,
        rrf: chunk.rrf,
        ranks: { ...chunk.ranks },
        matched: chunk.content,
      });
      continue;
    }
    for (const [method, rank] of Object.entries(chunk.ranks) as [SearchMethod, number][]) {
      study.ranks[method] = Math.min(study.ranks[method] ?? Infinity, rank);
    }
  }
  // `chunks` is sorted by rrf, so the first chunk seen per study is its best.
  return [...studies.values()];
}
