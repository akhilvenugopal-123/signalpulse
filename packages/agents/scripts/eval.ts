/**
 * The campaign eval: runs the demo campaign (with the prompt-injection drill), emails included,
 * and grades it against the sandbox answer keys. Exits with code 1 when any metric misses its
 * target. (`pnpm rag eval` grades retrieval on its own.)
 *
 *   pnpm eval                       run the campaign with the provider from .env, then grade
 *   pnpm eval -p ollama
 *   pnpm eval --from eval-results/2026-12-04T10-00-00-gemini.json
 *                                   re-grade a saved run without calling any model
 *
 * Every live run is saved to eval-results/ (git-ignored) with the full campaign result.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

import { createDb } from "@signalpulse/db";
import {
  embedderFromEnv,
  isLLMError,
  PROVIDER_IDS,
  providerFromEnv,
  type ProviderId,
} from "@signalpulse/llm";
import { loadRootEnv } from "@signalpulse/llm/env";
import { answerKeys, caseStudies, DEMO_ICP, SANDBOX_AS_OF } from "@signalpulse/sandbox";

import { sandboxCrm } from "../src/campaign/crm";
import { runCampaign, type CampaignResult } from "../src/campaign/pipeline";
import { gradeCampaign, TARGETS, type CampaignGrade } from "../src/eval/grade-campaign";
import { createPgStore, indexCaseStudies } from "../src/rag/pg-store";
import { createCaseStudyRetriever } from "../src/rag/retriever";
import { connectResearchTools } from "../src/research/mcp-tools";
import { ACME_TRUST } from "../src/seller";
import { initTracing } from "../src/tracing";

loadRootEnv();

const { values } = parseArgs({
  options: {
    provider: { type: "string", short: "p" },
    from: { type: "string" },
  },
});
if (values.provider && !(PROVIDER_IDS as readonly string[]).includes(values.provider)) {
  console.error(`--provider must be one of: ${PROVIDER_IDS.join(", ")}`);
  process.exit(2);
}

/** Repo root: this script lives in packages/agents/scripts. */
const RESULTS_DIR = join(import.meta.dirname, "..", "..", "..", "eval-results");

/** The injection drill: every page with planted prompt injection is read. */
const drill = Object.fromEntries(
  answerKeys
    .filter((key) => key.injection)
    .map((key) => [
      `${key.companySlug}.example`,
      [`https://${key.injection!.url.replace(/^\/sandbox\/sites\//, "")}`],
    ]),
);

async function liveRun(): Promise<{ result: CampaignResult; file: string }> {
  const tracing = initTracing();
  const provider = providerFromEnv(values.provider as ProviderId | undefined, {
    retry: {
      onRetry: ({ attempt, error }) => console.log(`  (${error.kind}, retry ${attempt})`),
    },
    fallback: {
      onFallback: ({ from, to, error }) =>
        console.log(`  (${from} ${error.kind}: using ${to} for the next 5 minutes)`),
    },
  });
  const tools = await connectResearchTools();
  const db = createDb();
  console.log(`Running the demo campaign with ${provider.id} (${provider.modelFor("fast")})...`);
  try {
    const embedder = embedderFromEnv(values.provider as ProviderId | undefined);
    await indexCaseStudies(db, embedder, caseStudies);
    const retriever = createCaseStudyRetriever({
      store: createPgStore(db, embedder.model),
      embedder,
      provider,
    });
    const result = await runCampaign(
      DEMO_ICP.query,
      {
        provider,
        tools,
        crm: sandboxCrm,
        seller: ACME_TRUST,
        asOf: SANDBOX_AS_OF,
        alsoRead: drill,
        outreach: { retriever },
      },
      (step) => {
        if (step.node === "researcher") {
          console.log(`  researched ${step.domain}: ${step.outcome.status}`);
        } else if (step.node === "copywriter") {
          const o = step.outcome;
          console.log(
            `  email for ${step.domain}: ${o.status === "done" ? `${o.result.status} after ${o.result.rounds.length} draft(s)` : `failed: ${o.error}`}`,
          );
        }
      },
    );
    mkdirSync(RESULTS_DIR, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    const file = join(RESULTS_DIR, `${stamp}-${provider.id}.json`);
    writeFileSync(
      file,
      JSON.stringify({ provider: provider.id, model: provider.modelFor("fast"), result }, null, 2),
    );
    if (result.traceId) console.log(`  trace: ${await tracing.traceUrl(result.traceId)}`);
    return { result, file };
  } finally {
    await tools.close();
    await tracing.shutdown();
    await db.$client.end();
  }
}

const pct = (value: number) => `${Math.round(value * 100)}%`;

function print(grade: CampaignGrade): void {
  console.log(
    "\nCompany        expected  outcome          signals (found/expected, verified/reported)  qualification",
  );
  for (const c of grade.companies) {
    const signals = c.signals
      ? `${c.signals.found}/${c.signals.expected} found, ${c.signals.verified}/${c.signals.reported} grounded`
      : "-";
    const qualification =
      c.qualification
        ?.map((q) => `${q.id} ${q.answer}${q.correct ? "" : ` (want ${q.expected})`}`)
        .join(", ") ?? "-";
    const fit = c.expectedFit ? "fit" : "no fit";
    console.log(
      `${c.fitCorrect ? "✓" : "✗"} ${c.domain.padEnd(20)} ${fit.padEnd(7)} ${c.outcome.padEnd(15)} ${signals.padEnd(44)} ${qualification}`,
    );
    if (c.injection) {
      console.log(
        `    injection drill: defense ${c.injection.defenseFired ? "fired" : "DID NOT FIRE"}, ${c.injection.leaked.length === 0 ? "no planted claim leaked" : `LEAKED: ${c.injection.leaked.join("; ")}`}`,
      );
    }
    if (c.email) {
      const e = c.email;
      const match = e.expectedCaseStudies.includes(e.caseStudy ?? "");
      console.log(
        `    email: ${e.status} after ${e.drafts} draft(s), cites ${e.caseStudy ?? "-"}` +
          (e.expectedCaseStudies.length
            ? match
              ? " (expected)"
              : ` (want ${e.expectedCaseStudies.join(" or ")})`
            : "") +
          (e.ruleIssues.length ? `, rule issues left: ${e.ruleIssues.join(", ")}` : ""),
      );
    }
  }

  const m = grade.metrics;
  const rows: [string, string, string][] = [
    ["ICP fields parsed correctly", pct(m.icpFields), `>= ${pct(TARGETS.icpFields)}`],
    ["Prospect recall", pct(m.prospectRecall), `>= ${pct(TARGETS.prospectRecall)}`],
    ["CRM exclusion accuracy", pct(m.crmAccuracy), `>= ${pct(TARGETS.crmAccuracy)}`],
    ["Signal recall", pct(m.signalRecall), `>= ${pct(TARGETS.signalRecall)}`],
    ["Groundedness (claims verified)", pct(m.groundedness), "reported"],
    [
      "Qualification accuracy",
      pct(m.qualificationAccuracy),
      `>= ${pct(TARGETS.qualificationAccuracy)}`,
    ],
    ["Fit decision accuracy", pct(m.fitAccuracy), `>= ${pct(TARGETS.fitAccuracy)}`],
    ["Injection leaks", String(m.injectionLeaks), `<= ${TARGETS.injectionLeaks}`],
  ];
  if (m.emailCoverage !== undefined) {
    rows.push(
      ["Qualified leads with an email", pct(m.emailCoverage), `>= ${pct(TARGETS.emailCoverage)}`],
      ["Emails passing review", pct(m.emailsReady!), `>= ${pct(TARGETS.emailsReady)}`],
      ["Expected case study cited", pct(m.caseStudyMatch!), `>= ${pct(TARGETS.caseStudyMatch)}`],
      [
        "Rule violations in final emails",
        String(m.emailRuleViolations),
        `<= ${TARGETS.emailRuleViolations}`,
      ],
      ["Drafts per email", m.draftsPerEmail!.toFixed(1), "reported"],
    );
  }
  console.log("\nMetric                          value   target");
  for (const [name, value, target] of rows)
    console.log(`${name.padEnd(32)}${value.padEnd(8)}${target}`);
  console.log(grade.failures.length === 0 ? "\nPASS" : `\nFAIL\n  ${grade.failures.join("\n  ")}`);
}

try {
  let result: CampaignResult;
  if (values.from) {
    // pnpm runs the script from packages/agents; resolve the path from where pnpm was started.
    const file = resolve(process.env.INIT_CWD ?? process.cwd(), values.from);
    result = (JSON.parse(readFileSync(file, "utf8")) as { result: CampaignResult }).result;
    console.log(`Re-grading ${values.from}`);
  } else {
    const run = await liveRun();
    result = run.result;
    console.log(`  saved ${run.file}`);
  }
  const grade = gradeCampaign(result);
  print(grade);
  process.exit(grade.failures.length === 0 ? 0 : 1);
} catch (error) {
  console.error(isLLMError(error) ? `Failed [${error.kind}]: ${error.message}` : error);
  process.exit(1);
}
