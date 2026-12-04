/**
 * Server only: what a campaign run needs, built once per server and reused by every run: the
 * model provider, the research tools (the MCP server, in process), Postgres and the case study
 * index. Lives on globalThis so dev-mode reloads don't open a new database pool each time.
 */
import {
  ACME_TRUST,
  connectResearchTools,
  createCaseStudyRetriever,
  createPgStore,
  indexCaseStudies,
  initTracing,
  sandboxCrm,
  saveCampaign,
  type CampaignStreamOptions,
  type CaseStudyRetriever,
  type ResearchTools,
  type Tracing,
} from "@signalpulse/agents";
import { createDb, type Database } from "@signalpulse/db";
import { embedderFromEnv, providerFromEnv, type LLMProvider } from "@signalpulse/llm";
import { loadRootEnv } from "@signalpulse/llm/env";
import { caseStudies, injectionDrillPages, SANDBOX_AS_OF } from "@signalpulse/sandbox";

// Locally the keys live in the repo-root .env, which Next.js doesn't read from apps/web.
// On Vercel there's no file and the project's environment variables are used.
loadRootEnv();

interface Runtime {
  provider: LLMProvider;
  tools: ResearchTools;
  db: Database;
  retriever: CaseStudyRetriever;
  tracing: Tracing;
}

async function createRuntime(): Promise<Runtime> {
  const provider = providerFromEnv(undefined, {
    retry: {
      onRetry: ({ attempt, error }) =>
        console.log(`[campaign] ${error.kind}, retry ${attempt}: ${error.message}`),
    },
    fallback: {
      onFallback: ({ from, to, error }) =>
        console.log(`[campaign] ${from} ${error.kind}: using ${to} for the next 5 minutes`),
    },
  });
  const db = createDb();
  const embedder = embedderFromEnv();
  // Only changed chunks are embedded, so after the first run this costs one database read.
  await indexCaseStudies(db, embedder, caseStudies);
  const tools = await connectResearchTools();
  const retriever = createCaseStudyRetriever({
    store: createPgStore(db, embedder.model),
    embedder,
    provider,
  });
  return { provider, tools, db, retriever, tracing: initTracing() };
}

const shared = globalThis as typeof globalThis & { signalpulseRuntime?: Promise<Runtime> };

function runtime(): Promise<Runtime> {
  shared.signalpulseRuntime ??= createRuntime().catch((error: unknown) => {
    // Let the next request try again (e.g. once Postgres is up).
    shared.signalpulseRuntime = undefined;
    throw error;
  });
  return shared.signalpulseRuntime;
}

export interface RunRequest {
  threadId: string;
  runId: string;
  /** The rep's request. */
  request: string;
  /** Also read every page with planted prompt injection, to show the defense working. */
  drill: boolean;
  signal: AbortSignal;
}

/** Everything streamCampaign needs for one run of the Acme Trust demo. */
export async function campaignStreamOptions(run: RunRequest): Promise<CampaignStreamOptions> {
  const { provider, tools, db, retriever, tracing } = await runtime();
  return {
    threadId: run.threadId,
    runId: run.runId,
    request: run.request,
    signal: run.signal,
    campaign: {
      provider,
      tools,
      crm: sandboxCrm,
      seller: ACME_TRUST,
      asOf: SANDBOX_AS_OF,
      outreach: { retriever },
      ...(run.drill && { alsoRead: injectionDrillPages() }),
    },
    save: async (result) =>
      (await saveCampaign(db, result, { sellerId: ACME_TRUST.id })).campaignId,
    ...(tracing.enabled && { traceUrl: (traceId: string) => tracing.traceUrl(traceId) }),
  };
}
