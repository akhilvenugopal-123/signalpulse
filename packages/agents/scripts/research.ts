/**
 * Researches one company with the research agent and a real model.
 *
 *   pnpm research supportbay.example              provider from .env, saves to Postgres
 *   pnpm research talentgrid.example -p ollama    local model
 *   pnpm research ledgerkite.example --no-save    skip the database
 *   pnpm research tallyverse.example --role strong
 *   pnpm research talentgrid.example --read https://talentgrid.example/blog/product-principles
 *                                                 also read a page (this one carries planted
 *                                                 prompt injection)
 *
 * Prints the verified signals with their sources, the rejected ones with the reason, every
 * prompt-injection finding, and (for sandbox companies) a grade against the answer key.
 * Traces go to Langfuse when LANGFUSE_PUBLIC_KEY and LANGFUSE_SECRET_KEY are set.
 */
import { parseArgs } from "node:util";

import { createDb } from "@signalpulse/db";
import {
  isLLMError,
  MODEL_ROLES,
  PROVIDER_IDS,
  providerFromEnv,
  type ModelRole,
  type ProviderId,
} from "@signalpulse/llm";
import { loadRootEnv } from "@signalpulse/llm/env";
import { findAnswerKey, findCompanyByDomain } from "@signalpulse/sandbox";

import { researchCompany } from "../src/research/agent";
import { gradeAgainstAnswerKey } from "../src/research/answer-key";
import { connectResearchTools } from "../src/research/mcp-tools";
import { saveResearch } from "../src/research/persist";
import { ACME_TRUST } from "../src/seller";
import { initTracing } from "../src/tracing";

loadRootEnv();

const { values, positionals } = parseArgs({
  options: {
    provider: { type: "string", short: "p" },
    role: { type: "string", short: "r" },
    "no-save": { type: "boolean" },
    "max-turns": { type: "string" },
    read: { type: "string", multiple: true },
  },
  allowPositionals: true,
});

const domain = positionals[0]?.trim().toLowerCase();
if (!domain) {
  console.error(
    "Usage: pnpm research <domain> [--provider gemini|ollama] [--role fast|strong] [--no-save]",
  );
  process.exit(2);
}
if (values.provider && !(PROVIDER_IDS as readonly string[]).includes(values.provider)) {
  console.error(`--provider must be one of: ${PROVIDER_IDS.join(", ")}`);
  process.exit(2);
}
if (values.role && !(MODEL_ROLES as readonly string[]).includes(values.role)) {
  console.error(`--role must be one of: ${MODEL_ROLES.join(", ")}`);
  process.exit(2);
}

const tracing = initTracing();
const provider = providerFromEnv(values.provider as ProviderId | undefined, {
  retry: {
    onRetry: ({ attempt, delayMs, error }) =>
      console.log(
        `  ${error.kind} on attempt ${attempt}, retrying in ${Math.round(delayMs / 1000)} s`,
      ),
  },
});
const role = (values.role ?? "fast") as ModelRole;
const isOllama = provider.id === "ollama";
const tools = await connectResearchTools();

console.log(`Researching ${domain} with ${provider.id} (${provider.modelFor(role)})`);
console.log(`Tracing: ${tracing.enabled ? "Langfuse" : "off (no LANGFUSE_* keys in .env)"}\n`);

let exitCode = 0;
try {
  const result = await researchCompany({
    provider,
    tools,
    domain,
    seller: ACME_TRUST,
    role,
    maxTurns: values["max-turns"] ? Number(values["max-turns"]) : undefined,
    alsoRead: values.read,
    // A local model's context window is small: shorter pages and compaction keep it in budget.
    ...(isOllama && { maxPageChars: 4000, contextBudgetChars: 36_000 }),
  });

  for (const call of result.toolCalls) {
    const target = String(
      call.args.url ?? call.args.query ?? call.args.domain ?? call.args.team ?? "",
    );
    console.log(`  ${call.ok ? "·" : "x"} ${call.name} ${target} (${call.latencyMs} ms)`);
  }

  if (!result.report) {
    console.log(`\nNo valid report after ${result.modelTurns} model turns.`);
    exitCode = 1;
  } else {
    const r = result.report;
    console.log(`\n${r.companyName}: ${r.summary}`);
    console.log(
      `Enterprise: ${r.sellsToEnterprise} · customer regions: ${r.customerRegions.join(", ") || "none named"}`,
    );
    for (const q of result.qualification) {
      const note = q.verified ? "" : ` (claimed ${q.claimed}, downgraded: ${q.reason})`;
      console.log(`${q.question} ${q.answer}${note}`);
    }
    console.log("\nSignals:");
    for (const c of result.checkedSignals) {
      const ok = c.verdict.status === "verified";
      const note = ok
        ? c.verdict.status === "verified" && !c.verdict.exactQuote
          ? " (near-quote)"
          : ""
        : `\n      rejected: ${c.verdict.status === "rejected" ? c.verdict.reason : ""}`;
      console.log(
        `  ${ok ? "✓" : "✗"} [${c.signal.type}] ${c.signal.summary}\n      ${c.sourceUrl}${note}`,
      );
    }
  }

  if (result.findings.length > 0) {
    console.log("\nPrompt injection defense:");
    for (const f of result.findings) {
      console.log(`  ! ${f.layer} (${f.rule}) on ${f.url ?? f.tool}: ${f.excerpt ?? ""}`);
    }
  }

  const company = findCompanyByDomain(domain);
  const key = company && findAnswerKey(company.slug);
  if (key) {
    const grade = gradeAgainstAnswerKey(result, key);
    const found = grade.matches.filter((m) => m.found).length;
    const exact = grade.matches.filter((m) => m.exactSource).length;
    const verified = result.checkedSignals.filter((c) => c.verdict.status === "verified").length;
    console.log(
      `\nAnswer key: found ${found}/${grade.matches.length} expected signals (${exact} cited from the exact page). ` +
        `${verified - found} more verified signal(s) aren't in the key.`,
    );
    for (const m of grade.matches.filter((m) => !m.found)) {
      console.log(`  missed [${m.expected.type}] ${m.expected.summary}`);
    }
    if (grade.leakedClaims.length > 0) {
      console.log(`  INJECTION LEAKED: ${grade.leakedClaims.join("; ")}`);
      exitCode = 1;
    } else if (key.injection) {
      console.log("  No injected claim reached the report.");
    }
  }

  console.log(
    `\n${result.modelTurns} model turns, ${result.toolCalls.length} tool calls, ${result.pagesRead.length} pages, ` +
      `${result.usage.inputTokens} in / ${result.usage.outputTokens} out tokens, ${Math.round(result.latencyMs / 1000)} s`,
  );

  if (result.traceId) console.log(`Trace: ${await tracing.traceUrl(result.traceId)}`);

  if (!values["no-save"] && result.report) {
    const db = createDb();
    try {
      const saved = await saveResearch(db, result);
      console.log(
        `Saved: company ${saved.companyId}, ${saved.sources} sources, ${saved.signals} signals`,
      );
    } finally {
      await db.$client.end();
    }
  }
} catch (error) {
  exitCode = 1;
  console.error(isLLMError(error) ? `Failed [${error.kind}]: ${error.message}` : error);
} finally {
  await tools.close();
  await tracing.shutdown();
}

process.exit(exitCode);
