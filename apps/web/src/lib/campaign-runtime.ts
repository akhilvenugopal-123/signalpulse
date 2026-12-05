/**
 * Server only: what a campaign run needs, built once per server and reused by every run: the
 * model provider, the research tools (the MCP server, in process), Postgres, the case study
 * index, the checkpointer that keeps runs paused for review, the mailer (Mailpit, sandbox
 * addresses only) and the rep's learned preferences. Lives on globalThis so dev-mode reloads
 * don't open a new database pool each time.
 */
import {
  ACME_TRUST,
  complianceAgent,
  connectResearchTools,
  createCaseStudyRetriever,
  createMailpitMailer,
  createPgPreferenceStore,
  createPgStore,
  createPostgresCheckpointer,
  indexCaseStudies,
  initTracing,
  pendingReviews,
  recordReview,
  sandboxOnly,
  saveCampaign,
  type ApprovalResponse,
  type CampaignOptions,
  type CampaignStreamOptions,
  type ComplianceGate,
  type CaseStudyRetriever,
  type Mailer,
  type PendingReview,
  type Preference,
  type PreferenceStore,
  type ResearchTools,
  type Tracing,
} from "@signalpulse/agents";
import { createDb, type Database } from "@signalpulse/db";
import { embedderFromEnv, providerFromEnv, type LLMProvider } from "@signalpulse/llm";
import { loadRootEnv } from "@signalpulse/llm/env";
import {
  caseStudies,
  DEMO_SELLER,
  findContact,
  injectionDrillPages,
  SANDBOX_AS_OF,
} from "@signalpulse/sandbox";

// Locally the keys live in the repo-root .env, which Next.js doesn't read from apps/web.
// On Vercel there's no file and the project's environment variables are used.
loadRootEnv();

/** Mailpit's web UI and HTTP API (docker compose). */
export const MAILBOX_URL = process.env.MAILPIT_URL?.trim() || "http://localhost:8025";

interface Runtime {
  provider: LLMProvider;
  tools: ResearchTools;
  compliance: ComplianceGate;
  db: Database;
  retriever: CaseStudyRetriever;
  checkpointer: NonNullable<CampaignOptions["checkpointer"]>;
  mailer: Mailer;
  preferences: PreferenceStore;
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
  return {
    provider,
    tools,
    // The compliance agent, over A2A: in process unless COMPLIANCE_AGENT_URL points at another
    // deployment (this app serves it at /api/a2a/compliance).
    compliance: complianceAgent({ url: process.env.COMPLIANCE_AGENT_URL || undefined }),
    db,
    retriever,
    checkpointer: await createPostgresCheckpointer(db.$client),
    // The sandbox only ever emails its fictional .example contacts.
    mailer: sandboxOnly(createMailpitMailer(MAILBOX_URL)),
    preferences: createPgPreferenceStore(db),
    tracing: initTracing(),
  };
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
  /** The rep's request (not needed to resume). */
  request?: string;
  /** Also read every page with planted prompt injection, to show the defense working. */
  drill: boolean;
  /** The rep's decisions, to resume a run paused for review. */
  resume?: ApprovalResponse;
  /** Show a run paused for review again (from the approval queue). */
  reopen?: boolean;
  signal: AbortSignal;
}

/** Everything streamCampaign needs for one run of the Acme Trust demo. */
export async function campaignStreamOptions(run: RunRequest): Promise<CampaignStreamOptions> {
  const { provider, tools, compliance, db, retriever, checkpointer, mailer, preferences, tracing } =
    await runtime();
  const memory = await preferences.recall(ACME_TRUST.id);
  return {
    threadId: run.threadId,
    runId: run.runId,
    request: run.request,
    resume: run.resume,
    reopen: run.reopen,
    signal: run.signal,
    memory: memory.map(({ id, content }) => ({ id, content })),
    mailbox: MAILBOX_URL,
    campaign: {
      provider,
      tools,
      compliance,
      seller: ACME_TRUST,
      asOf: SANDBOX_AS_OF,
      outreach: { retriever, preferences: memory.map((p) => p.content) },
      review: { contactFor: findContact, sender: DEMO_SELLER.rep, mailer, preferences },
      checkpointer,
      ...(run.drill && { alsoRead: injectionDrillPages() }),
    },
    // A new run is saved whole; a resumed one updates the drafts with the rep's review.
    save: async (result) =>
      result.resumed
        ? (await recordReview(db, result)).campaignId
        : (await saveCampaign(db, result, { sellerId: ACME_TRUST.id })).campaignId,
    ...(tracing.enabled && { traceUrl: (traceId: string) => tracing.traceUrl(traceId) }),
  };
}

/** The rep's learned preferences, newest first. */
export async function listPreferences(): Promise<Preference[]> {
  return (await runtime()).preferences.recall(ACME_TRUST.id, 50);
}

export async function forgetPreference(id: string): Promise<boolean> {
  return (await runtime()).preferences.forget(ACME_TRUST.id, id);
}

/** The approval queue: campaigns waiting for the rep's review. */
export async function listPendingReviews(): Promise<PendingReview[]> {
  return pendingReviews((await runtime()).db, ACME_TRUST.id);
}
