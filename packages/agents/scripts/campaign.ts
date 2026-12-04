/**
 * Runs a whole campaign: the rep's request -> ICP -> prospects -> parallel research -> scored
 * leads, printing each step as the supervisor finishes it.
 *
 *   pnpm campaign                               the demo request, provider from .env, saves
 *   pnpm campaign "Fintechs in India that..."   your own request
 *   pnpm campaign --drill                       also read the pages with planted injection
 *   pnpm campaign -p ollama --no-save
 */
import { parseArgs } from "node:util";

import { createDb } from "@signalpulse/db";
import { isLLMError, PROVIDER_IDS, providerFromEnv, type ProviderId } from "@signalpulse/llm";
import { loadRootEnv } from "@signalpulse/llm/env";
import { answerKeys, DEMO_ICP, SANDBOX_AS_OF } from "@signalpulse/sandbox";

import { sandboxCrm } from "../src/campaign/crm";
import { saveCampaign } from "../src/campaign/persist";
import { runCampaign, type CampaignResult } from "../src/campaign/pipeline";
import { fundedSince } from "../src/icp/dates";
import { connectResearchTools } from "../src/research/mcp-tools";
import { ACME_TRUST } from "../src/seller";
import { initTracing } from "../src/tracing";

loadRootEnv();

const { values, positionals } = parseArgs({
  options: {
    provider: { type: "string", short: "p" },
    "no-save": { type: "boolean" },
    drill: { type: "boolean" },
    concurrency: { type: "string" },
  },
  allowPositionals: true,
});
if (values.provider && !(PROVIDER_IDS as readonly string[]).includes(values.provider)) {
  console.error(`--provider must be one of: ${PROVIDER_IDS.join(", ")}`);
  process.exit(2);
}

const request = positionals.join(" ").trim() || DEMO_ICP.query;
const tracing = initTracing();
const provider = providerFromEnv(values.provider as ProviderId | undefined, {
  retry: {
    onRetry: ({ attempt, delayMs, error }) =>
      console.log(`    (${error.kind}, retry ${attempt} in ${Math.round(delayMs / 1000)} s)`),
  },
});
const tools = await connectResearchTools();

/** The injection drill: make the agents read every page with planted prompt injection. */
const alsoRead = values.drill
  ? Object.fromEntries(
      answerKeys
        .filter((key) => key.injection)
        .map((key) => [
          `${key.companySlug}.example`,
          [`https://${key.injection!.url.replace(/^\/sandbox\/sites\//, "")}`],
        ]),
    )
  : undefined;

console.log(`Campaign for ${ACME_TRUST.name} with ${provider.id} (${provider.modelFor("fast")})`);
console.log(`Request: ${request}`);
console.log(
  `Tracing: ${tracing.enabled ? "Langfuse" : "off"}${values.drill ? " · injection drill on" : ""}\n`,
);

const started = performance.now();
const elapsed = () => `${Math.round((performance.now() - started) / 1000)} s`;

let exitCode = 0;
try {
  const result: CampaignResult = await runCampaign(
    request,
    {
      provider,
      tools,
      crm: sandboxCrm,
      seller: ACME_TRUST,
      asOf: SANDBOX_AS_OF,
      alsoRead,
      concurrency: values.concurrency ? Number(values.concurrency) : undefined,
    },
    (step) => {
      if (step.node === "icp_parser") {
        const icp = step.icp;
        const since = fundedSince(icp, SANDBOX_AS_OF);
        const parts = [
          icp.industry,
          icp.hqCountry,
          since && `funded since ${since}`,
          icp.sellsToRegions.length > 0 && `sells to ${icp.sellsToRegions.join(", ")}`,
          icp.sellsToEnterprise && "enterprise",
          icp.excludeCrmAccounts && "skip CRM accounts",
        ].filter(Boolean);
        console.log(`✓ ICP parsed: ${parts.join(" · ")} (${elapsed()})`);
      } else if (step.node === "prospector") {
        const p = step.prospect;
        console.log(
          `✓ Prospector: search_companies ${JSON.stringify(p.filters)} -> ${p.candidates.length + p.excluded.length + p.overLimit.length} companies`,
        );
        for (const e of p.excluded) console.log(`    skipped ${e.candidate.name}: ${e.reason}`);
        console.log(`    researching ${p.candidates.map((c) => c.name).join(", ")}`);
      } else if (step.node === "researcher") {
        const { domain, outcome } = step;
        if (outcome.status === "failed") {
          console.log(`✗ Research ${domain} failed: ${outcome.error}`);
        } else {
          const r = outcome.result;
          const verified = r.checkedSignals.filter((c) => c.verdict.status === "verified").length;
          const answers = r.qualification.map((q) => `${q.id} ${q.answer}`).join(", ");
          const blocked =
            r.findings.length > 0 ? ` · ${r.findings.length} injection finding(s) blocked` : "";
          console.log(
            `✓ Researched ${domain}: ${verified}/${r.checkedSignals.length} signals verified · ${answers}${blocked} (${Math.round(r.latencyMs / 1000)} s)`,
          );
        }
      }
    },
  );

  console.log("\nLeads:");
  for (const lead of result.leads) {
    const label = lead.status === "qualified" ? "QUALIFIED   " : "DISQUALIFIED";
    console.log(`  ${label} ${String(lead.score).padStart(3)}  ${lead.companyName}`);
    for (const item of lead.items) {
      console.log(
        `      ${String(item.points).padStart(2)}/${item.max} ${item.label}: ${item.detail}`,
      );
    }
    for (const reason of lead.reasons) console.log(`      -> ${reason}`);
  }
  for (const e of result.prospect.excluded) {
    console.log(`  SKIPPED           ${e.candidate.name}  -> ${e.reason}`);
  }

  console.log(
    `\n${result.usage.inputTokens} in / ${result.usage.outputTokens} out tokens, ${Math.round(result.latencyMs / 1000)} s`,
  );
  if (result.traceId) console.log(`Trace: ${await tracing.traceUrl(result.traceId)}`);

  if (!values["no-save"]) {
    const db = createDb();
    try {
      const saved = await saveCampaign(db, result, { sellerId: ACME_TRUST.id });
      console.log(
        `Saved campaign ${saved.campaignId}: ${saved.leads} leads, ${saved.signals} signals`,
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
