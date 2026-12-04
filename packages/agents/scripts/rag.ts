/**
 * The case study index (RAG) from the command line.
 *
 *   pnpm rag index              index Acme Trust's case studies (embeds only what changed)
 *   pnpm rag search "<text>"    show what keyword, vector, fused and reranked search return
 *   pnpm rag eval               compare keyword / vector / hybrid / hybrid + rerank on the
 *                               retrieval answer keys; exits 1 if the app's setup misses a target
 *   -p ollama                   use Ollama (needs `ollama pull nomic-embed-text`)
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";

import { createDb } from "@signalpulse/db";
import {
  embedderFromEnv,
  isLLMError,
  PROVIDER_IDS,
  providerFromEnv,
  type EmbeddingProvider,
  type ProviderId,
} from "@signalpulse/llm";
import { loadRootEnv } from "@signalpulse/llm/env";
import { caseStudies, retrievalQueries } from "@signalpulse/sandbox";

import {
  RETRIEVAL_SETUPS,
  RETRIEVAL_TARGETS,
  retrievalFailures,
  scoreRetrieval,
  type QueryOutcome,
  type RetrievalScores,
} from "../src/eval/grade-retrieval";
import { createPgStore, indexCaseStudies } from "../src/rag/pg-store";
import { createCaseStudyRetriever } from "../src/rag/retriever";

loadRootEnv();

const { values, positionals } = parseArgs({
  options: { provider: { type: "string", short: "p" } },
  allowPositionals: true,
});
if (values.provider && !(PROVIDER_IDS as readonly string[]).includes(values.provider)) {
  console.error(`--provider must be one of: ${PROVIDER_IDS.join(", ")}`);
  process.exit(2);
}
const [command, ...rest] = positionals;
if (!command || !["index", "search", "eval"].includes(command)) {
  console.error('Usage: pnpm rag index | pnpm rag search "<text>" | pnpm rag eval [-p ollama]');
  process.exit(2);
}

const RESULTS_DIR = join(import.meta.dirname, "..", "..", "..", "eval-results");
const providerId = values.provider as ProviderId | undefined;
const embedder = embedderFromEnv(providerId);
// Patient retries: a 503 "high demand" spike on the free tier usually clears within a minute.
const provider = providerFromEnv(providerId, {
  retry: {
    maxAttempts: 5,
    baseDelayMs: 4_000,
    onRetry: ({ attempt, delayMs, error }) =>
      console.log(`    (${error.kind}, retry ${attempt} in ${Math.round(delayMs / 1000)} s)`),
  },
});
const db = createDb();

async function ensureIndex(): Promise<void> {
  const summary = await indexCaseStudies(db, embedder, caseStudies);
  console.log(
    `Index: ${summary.caseStudies} case studies with ${embedder.model}; ` +
      `${summary.embedded} chunks embedded, ${summary.unchanged} unchanged` +
      (summary.removed ? `, ${summary.removed} removed` : ""),
  );
}

async function search(query: string): Promise<void> {
  const store = createPgStore(db, embedder.model);
  const retriever = createCaseStudyRetriever({ store, embedder, provider });
  const [embedding] = await embedder.embed([query], "query");

  const keyword = await store.keyword(query, 5);
  const vector = await store.vector(embedding!, 5);
  console.log(`\nQuery: ${query}\n\nKeyword search (Postgres full-text):`);
  keyword.forEach((h, i) =>
    console.log(`  ${i + 1}. ${h.slug}#${h.ordinal}  ${h.score.toFixed(3)}`),
  );
  console.log("Vector search (pgvector, cosine):");
  vector.forEach((h, i) =>
    console.log(`  ${i + 1}. ${h.slug}#${h.ordinal}  ${h.score.toFixed(3)}`),
  );

  const result = await retriever.retrieve(query, { queryEmbedding: embedding, k: 5 });
  console.log("\nFused (RRF), then reranked:");
  for (const s of result.caseStudies) {
    const ranks = Object.entries(s.methodRanks)
      .map(([m, r]) => `${m} #${r}`)
      .join(", ");
    console.log(
      `  ${s.rank}. ${s.slug}  (fused #${s.fusedRank}; ${ranks})` +
        (s.rerankScore !== undefined ? `  rerank ${s.rerankScore}/10: ${s.rerankReason}` : ""),
    );
  }
}

async function evaluate(embedderForQueries: EmbeddingProvider): Promise<number> {
  const store = createPgStore(db, embedder.model);
  const retriever = createCaseStudyRetriever({ store, embedder, provider });
  // One request embeds every query; each setup reuses the vectors.
  const vectors = await embedderForQueries.embed(
    retrievalQueries.map((q) => q.query),
    "query",
  );

  const report: {
    setup: string;
    scores: RetrievalScores;
    outcomes: QueryOutcome[];
    rerankFailures: string[];
  }[] = [];
  for (const setup of RETRIEVAL_SETUPS) {
    const outcomes: QueryOutcome[] = [];
    const rerankFailures: string[] = [];
    for (const [i, q] of retrievalQueries.entries()) {
      const result = await retriever.retrieve(q.query, {
        mode: setup.mode,
        rerank: setup.rerank,
        k: 5,
        rerankTop: 5,
        queryEmbedding: vectors[i],
      });
      if (result.rerankError) rerankFailures.push(q.id);
      outcomes.push({
        id: q.id,
        relevant: q.relevant,
        returned: result.caseStudies.map((s) => s.slug),
      });
    }
    report.push({ setup: setup.name, scores: scoreRetrieval(outcomes), outcomes, rerankFailures });
    console.log(
      `  ${setup.name} done` +
        (rerankFailures.length
          ? ` (reranker failed on ${rerankFailures.join(", ")}; fused order used)`
          : ""),
    );
  }

  console.log("\nSetup              hit@1   recall@3   MRR");
  for (const row of report) {
    const s = row.scores;
    console.log(
      `${row.setup.padEnd(19)}${s.hitAt1.toFixed(2).padEnd(8)}${s.recallAt3.toFixed(2).padEnd(11)}${s.mrr.toFixed(2)}`,
    );
  }
  console.log("\nPer query (rank of the best case study; - = not in top 5):");
  console.log(`${"query".padEnd(25)}${report.map((r) => r.setup.padEnd(17)).join("")}`);
  for (const q of retrievalQueries) {
    const cells = report.map((r) => {
      const outcome = r.outcomes.find((o) => o.id === q.id)!;
      const rank = outcome.returned.indexOf(q.relevant[0]!) + 1;
      return (rank ? `#${rank}` : "-").padEnd(17);
    });
    console.log(`${q.id.padEnd(25)}${cells.join("")}`);
  }

  mkdirSync(RESULTS_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const file = join(RESULTS_DIR, `rag-${stamp}-${embedder.id}.json`);
  writeFileSync(
    file,
    JSON.stringify(
      { embeddingModel: embedder.model, reranker: provider.modelFor("fast"), report },
      null,
      2,
    ),
  );
  console.log(`\nSaved ${file}`);

  const app = report.find((r) => r.setup === "hybrid + rerank")!;
  const failures = retrievalFailures(app.scores);
  console.log(
    failures.length === 0
      ? `PASS (hybrid + rerank: recall@3 >= ${RETRIEVAL_TARGETS.recallAt3}, MRR >= ${RETRIEVAL_TARGETS.mrr})`
      : `FAIL\n  ${failures.join("\n  ")}`,
  );
  return failures.length === 0 ? 0 : 1;
}

let exitCode = 0;
try {
  await ensureIndex();
  if (command === "search") {
    const query = rest.join(" ").trim();
    if (!query) throw new Error('Give a search text: pnpm rag search "SOC 2 for a helpdesk"');
    await search(query);
  } else if (command === "eval") {
    exitCode = await evaluate(embedder);
  }
} catch (error) {
  exitCode = 1;
  console.error(isLLMError(error) ? `Failed [${error.kind}]: ${error.message}` : error);
} finally {
  await db.$client.end();
}
process.exit(exitCode);
