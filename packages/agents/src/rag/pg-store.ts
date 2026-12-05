/**
 * The Postgres store: keyword search with Postgres full-text search (the generated `tsv` column,
 * GIN index) and vector search with pgvector (cosine distance, HNSW index), both over the
 * `chunks` table. Plus indexing: case studies in, chunks with embeddings out.
 */
import {
  and,
  asc,
  caseStudies,
  chunks,
  cosineDistance,
  desc,
  eq,
  inArray,
  isNotNull,
  notInArray,
  sql,
  type Database,
} from "@signalpulse/db";
import type { EmbeddingProvider } from "@signalpulse/llm";
import type { SellerCaseStudy } from "@signalpulse/sandbox";

import { approxTokens, chunkCaseStudy } from "./chunk";
import { keywordTerms, type CaseStudyDocument, type ChunkHit, type SearchStore } from "./store";

export function createPgStore(db: Database, embeddingModel: string): SearchStore {
  const ofModel = and(eq(chunks.embeddingModel, embeddingModel), isNotNull(chunks.caseStudyId));
  const columns = {
    chunkId: chunks.id,
    slug: caseStudies.slug,
    ordinal: chunks.ordinal,
    content: chunks.content,
  };

  return {
    embeddingModel,

    async keyword(query, limit): Promise<ChunkHit[]> {
      const terms = keywordTerms(query);
      if (terms.length === 0) return [];
      // websearch_to_tsquery never fails on user input; "a or b or c" matches any term, and
      // ts_rank favors chunks with more (and rarer-in-the-chunk) matches.
      const tsquery = sql`websearch_to_tsquery('english', ${terms.join(" or ")})`;
      const score = sql<number>`ts_rank(${chunks.tsv}, ${tsquery})`.mapWith(Number);
      return (
        db
          .select({ ...columns, score })
          .from(chunks)
          .innerJoin(caseStudies, eq(chunks.caseStudyId, caseStudies.id))
          .where(and(ofModel, sql`${chunks.tsv} @@ ${tsquery}`))
          // Ties (common for keyword ranks) break on the passage itself, never on its random id,
          // so every database returns the same order. Recorded evals replay only if it does.
          .orderBy(desc(score), asc(caseStudies.slug), asc(chunks.ordinal))
          .limit(limit)
      );
    },

    async vector(embedding, limit): Promise<ChunkHit[]> {
      const distance = cosineDistance(chunks.embedding, embedding);
      return db
        .select({ ...columns, score: sql<number>`1 - (${distance})`.mapWith(Number) })
        .from(chunks)
        .innerJoin(caseStudies, eq(chunks.caseStudyId, caseStudies.id))
        .where(ofModel)
        .orderBy(distance, asc(caseStudies.slug), asc(chunks.ordinal))
        .limit(limit);
    },

    async documents(slugs): Promise<CaseStudyDocument[]> {
      if (slugs.length === 0) return [];
      const rows = await db
        .select({
          slug: caseStudies.slug,
          title: caseStudies.title,
          customerName: caseStudies.customerName,
          industry: caseStudies.industry,
          content: chunks.content,
        })
        .from(chunks)
        .innerJoin(caseStudies, eq(chunks.caseStudyId, caseStudies.id))
        .where(and(ofModel, inArray(caseStudies.slug, slugs)))
        .orderBy(asc(chunks.ordinal));
      return slugs.flatMap((slug) => {
        const own = rows.filter((r) => r.slug === slug);
        if (own.length === 0) return [];
        const { title, customerName, industry } = own[0]!;
        return [{ slug, title, customerName, industry, passages: own.map((r) => r.content) }];
      });
    },
  };
}

export interface IndexSummary {
  caseStudies: number;
  /** Chunks embedded in this run (new or changed). */
  embedded: number;
  /** Chunks already indexed with the same text and model. */
  unchanged: number;
  removed: number;
}

/**
 * Indexes the case studies: upserts each one, then re-chunks and re-embeds only the ones whose
 * chunks changed (or that have no vectors from this embedding model yet). Running it again with
 * nothing changed costs no embedding calls. Case studies no longer in the list are removed.
 */
export async function indexCaseStudies(
  db: Database,
  embedder: EmbeddingProvider,
  studies: readonly SellerCaseStudy[],
): Promise<IndexSummary> {
  const ids = new Map<string, string>();
  for (const study of studies) {
    const values = {
      slug: study.slug,
      title: study.title,
      customerName: study.customerName,
      industry: study.industry,
      techStack: study.techStack,
      summary: study.summary,
      body: study.body.join("\n\n"),
      metrics: study.metrics,
    };
    const [row] = await db
      .insert(caseStudies)
      .values(values)
      .onConflictDoUpdate({ target: caseStudies.slug, set: { ...values, updatedAt: new Date() } })
      .returning({ id: caseStudies.id });
    ids.set(study.slug, row!.id);
  }

  const stale = await db
    .select({ id: caseStudies.id })
    .from(caseStudies)
    .where(
      notInArray(
        caseStudies.slug,
        studies.map((s) => s.slug),
      ),
    );
  if (stale.length > 0) {
    await db.delete(caseStudies).where(
      inArray(
        caseStudies.id,
        stale.map((s) => s.id),
      ),
    );
  }

  const existing = await db
    .select({ caseStudyId: chunks.caseStudyId, ordinal: chunks.ordinal, content: chunks.content })
    .from(chunks)
    .where(and(eq(chunks.embeddingModel, embedder.model), isNotNull(chunks.caseStudyId)))
    .orderBy(asc(chunks.ordinal));

  const changed: { caseStudyId: string; ordinal: number; content: string }[] = [];
  let unchanged = 0;
  for (const study of studies) {
    const caseStudyId = ids.get(study.slug)!;
    const wanted = chunkCaseStudy(study);
    const have = existing.filter((c) => c.caseStudyId === caseStudyId).map((c) => c.content);
    if (have.length === wanted.length && wanted.every((c, i) => c.content === have[i])) {
      unchanged += wanted.length;
    } else {
      changed.push(...wanted.map((c) => ({ caseStudyId, ...c })));
    }
  }

  if (changed.length > 0) {
    const vectors = await embedder.embed(
      changed.map((c) => c.content),
      "document",
    );
    const touched = [...new Set(changed.map((c) => c.caseStudyId))];
    await db.transaction(async (tx) => {
      await tx
        .delete(chunks)
        .where(
          and(eq(chunks.embeddingModel, embedder.model), inArray(chunks.caseStudyId, touched)),
        );
      await tx.insert(chunks).values(
        changed.map((c, i) => ({
          caseStudyId: c.caseStudyId,
          ordinal: c.ordinal,
          content: c.content,
          tokenCount: approxTokens(c.content),
          embedding: vectors[i]!,
          embeddingModel: embedder.model,
        })),
      );
    });
  }

  return {
    caseStudies: studies.length,
    embedded: changed.length,
    unchanged,
    removed: stale.length,
  };
}
