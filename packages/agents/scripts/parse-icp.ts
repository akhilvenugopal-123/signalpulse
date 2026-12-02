/**
 * Turns a rep's request into an ICP with a real model, and grades the demo request.
 *
 *   pnpm icp:parse                          demo request, provider from .env
 *   pnpm icp:parse --provider ollama        or gemini, or all
 *   pnpm icp:parse "Fintechs in Kenya..."   your own request (printed, not graded)
 *
 * Exits with code 1 if any provider fails or the demo parse doesn't match the expectation.
 */
import { parseArgs } from "node:util";

import { isLLMError, PROVIDER_IDS, providerFromEnv, type ProviderId } from "@signalpulse/llm";
import { loadRootEnv } from "@signalpulse/llm/env";
import { DEMO_ICP, SANDBOX_AS_OF } from "@signalpulse/sandbox";

import { compareIcp } from "../src/icp/demo-expectation";
import { fundedSince } from "../src/icp/dates";
import { parseIcp } from "../src/icp/parse-icp";

loadRootEnv();

const { values, positionals } = parseArgs({
  options: { provider: { type: "string", short: "p" } },
  allowPositionals: true,
});

const choice = values.provider;
if (
  choice !== undefined &&
  choice !== "all" &&
  !(PROVIDER_IDS as readonly string[]).includes(choice)
) {
  console.error(`--provider must be one of: ${PROVIDER_IDS.join(", ")}, all`);
  process.exit(2);
}
const providers: (ProviderId | undefined)[] =
  choice === "all" ? [...PROVIDER_IDS] : [choice as ProviderId | undefined];

const request = positionals.join(" ").trim() || DEMO_ICP.query;
const isDemo = request === DEMO_ICP.query;

console.log(`Request${isDemo ? " (demo)" : ""}:\n  ${request}\n`);

let failed = false;
for (const id of providers) {
  try {
    const provider = providerFromEnv(id, {
      retry: {
        onRetry: ({ attempt, delayMs, error }) =>
          console.log(
            `  ${error.kind} on attempt ${attempt}, retrying in ${Math.round(delayMs / 1000)} s: ${error.message}`,
          ),
      },
    });
    console.log(`== ${provider.id} (${provider.modelFor("fast")}) ==`);

    const result = await parseIcp(provider, request);
    console.log(JSON.stringify(result.object, null, 2));
    console.log(
      `\n  ${result.latencyMs} ms, ${result.attempts} attempt(s), ` +
        `${result.usage.inputTokens} in / ${result.usage.outputTokens} out tokens`,
    );
    const asOf = isDemo ? SANDBOX_AS_OF : new Date().toISOString().slice(0, 10);
    console.log(
      `  funded since: ${fundedSince(result.object, asOf) ?? "any time"} (as of ${asOf})`,
    );

    if (isDemo) {
      const checks = compareIcp(result.object);
      const passed = checks.filter((c) => c.ok).length;
      console.log(`\n  Demo checks: ${passed}/${checks.length} fields correct`);
      for (const c of checks.filter((c) => !c.ok)) {
        console.log(
          `    x ${c.field}: expected ${JSON.stringify(c.expected)}, got ${JSON.stringify(c.actual)}`,
        );
      }
      if (passed < checks.length) failed = true;
    }
  } catch (error) {
    failed = true;
    const label = id ?? "provider";
    console.error(
      isLLMError(error)
        ? `  ${label} failed [${error.kind}]: ${error.message}`
        : `  ${label} failed: ${(error as Error).message}`,
    );
  }
  console.log();
}

process.exit(failed ? 1 : 0);
