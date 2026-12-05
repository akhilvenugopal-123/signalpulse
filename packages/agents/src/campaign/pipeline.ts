/**
 * A campaign: the rep's request in, scored leads and draft emails out. A supervisor graph in
 * LangGraph, where every worker reports back to the supervisor and the supervisor decides what
 * runs next:
 *
 *                 ┌──────────────► icp_parser ────────┐
 *                 │ ┌────────────► prospector ────────┤
 *   START ─► supervisor ─(Send ×N)─► researcher ×N ───┤ (in parallel, one per company)
 *                 │ ├────────────► scorer ────────────┤
 *                 │ ├─(Send ×M)──► copywriter ×M ─────┤ (one per qualified lead)
 *                 │ ├────────────► approval ──────────┤ (pauses until the rep decides)
 *                 │ ├────────────► sender ────────────┤ (sends what the rep approved)
 *                 │ ├────────────► learner ───────────┤ (learns from the rep's edits)
 *                 └─► END  ◄──────────────────────────┘ (each worker returns to supervisor)
 *
 * The supervisor's routing is code, not a model: which step comes next is a cheap, testable
 * decision. Models do the judgment work inside the workers (parsing the request, researching,
 * writing). A research run that fails (quota, outage) is retried once before the company is
 * dropped. The copywriter (outreach/writer.ts) is itself a small graph: retrieve case studies,
 * draft, review, rewrite.
 *
 * With CampaignOptions.review, nothing is sent without the rep (human in the loop): the
 * approval node calls LangGraph's interrupt(), the checkpointer saves the run, and
 * resumeCampaign() continues it with the rep's decisions, minutes or days later (review.ts).
 *
 * Two streams come out of a run: each finished step (LangGraph "updates"), and progress from
 * inside the workers while they run (LangGraph "custom": a worker started, called a tool,
 * finished a draft). The CLI prints them; the AG-UI adapter (agui/) turns them into events.
 */
import {
  Annotation,
  Command,
  END,
  interrupt,
  Send,
  START,
  StateGraph,
  type BaseCheckpointSaver,
  type LangGraphRunnableConfig,
} from "@langchain/langgraph";
import { propagateAttributes, startActiveObservation, startObservation } from "@langfuse/tracing";
import { addUsage, type LLMProvider, type TokenUsage } from "@signalpulse/llm";

import { parseIcp } from "../icp/parse-icp";
import type { Icp } from "../icp/schema";
import { learnPreferences } from "../memory/preferences";
import { writeOutreach, type OutreachResult, type WritingProgress } from "../outreach/writer";
import type { CaseStudyRetriever } from "../rag/retriever";
import { researchCompany, type ResearchOptions, type ResearchResult } from "../research/agent";
import { observeTools, type ResearchTools, type ToolActivity } from "../research/mcp-tools";
import type { SellerProfile } from "../seller";
import { observeCompliance, type ComplianceGate } from "./compliance";
import { prospect, type ProspectResult } from "./prospect";
import {
  acceptedDecisions,
  approvalRequest,
  reviewFeedback,
  sendApproved,
  type ApprovalRequest,
  type ApprovalResponse,
  type DeliveryOutcome,
  type ReviewOptions,
} from "./review";
import { scoreLead, type LeadAssessment } from "./score";

export type ResearchOutcome =
  { status: "done"; result: ResearchResult } | { status: "failed"; error: string };

export type OutreachOutcome =
  { status: "done"; result: OutreachResult } | { status: "failed"; error: string };

export interface CampaignOptions {
  provider: LLMProvider;
  tools: ResearchTools;
  /** The compliance agent, asked over A2A before anyone is contacted. */
  compliance: ComplianceGate;
  seller: SellerProfile;
  /** "Today" for relative dates. The sandbox uses its fixed SANDBOX_AS_OF. */
  asOf: string;
  /** Most companies to research. Default 5. */
  maxCompanies?: number;
  /** Research runs at the same time. Default 2, to stay inside free-tier rate limits. */
  concurrency?: number;
  /** Extra pages to read per company, e.g. the eval's prompt-injection drill. */
  alsoRead?: Record<string, string[]>;
  /** Passed to each research agent (turn limits, page sizes, context budget). */
  research?: Pick<ResearchOptions, "role" | "maxTurns" | "maxPageChars" | "contextBudgetChars">;
  /** Draft an email for every qualified lead. Without it the campaign stops at scoring. */
  outreach?: {
    retriever: CaseStudyRetriever;
    maxDrafts?: number;
    /** How the rep likes emails written, learned from past reviews (memory/). */
    preferences?: string[];
  };
  /**
   * Have the rep approve every email before it's sent (needs `checkpointer`). Without it the
   * campaign ends with the drafts.
   */
  review?: ReviewOptions;
  /** Saves the run's state after every step, so a run paused for review can be resumed. */
  checkpointer?: BaseCheckpointSaver;
  /** The run's thread id in the checkpointer. Default: a new one. */
  threadId?: string;
  /** Stops the run, e.g. when the browser that started it goes away. */
  signal?: AbortSignal;
}

/** A preference the learner saved after this review. */
export interface LearnedPreference {
  id: string;
  content: string;
}

export interface CampaignResult {
  request: string;
  seller: string;
  asOf: string;
  icp: Icp;
  prospect: ProspectResult;
  research: Record<string, ResearchOutcome>;
  /** Qualified first, then by score. */
  leads: LeadAssessment[];
  /** Whether the run drafted emails (CampaignOptions.outreach was set). */
  writeEmails: boolean;
  /** The email for each qualified lead, by domain (empty when outreach is off). */
  outreach: Record<string, OutreachOutcome>;
  /** "awaiting_approval": paused until the rep reviews the emails (see `approval`). */
  status: "completed" | "awaiting_approval";
  /** Whether the rep reviews the emails before they're sent (CampaignOptions.review). */
  reviewEmails: boolean;
  /** What the rep is asked, while the run is paused. */
  approval?: ApprovalRequest;
  /** The rep's decisions, once given. */
  decisions?: ApprovalResponse;
  /** What happened to each reviewed email. */
  delivery?: Record<string, DeliveryOutcome>;
  /** Preferences learned from this review. */
  learned?: LearnedPreference[];
  /** Why learning failed (the emails were still sent). */
  learnError?: string;
  /** The checkpointer thread, for resuming. */
  threadId?: string;
  /** This result comes from resumeCampaign: the rep's decisions were applied. */
  resumed: boolean;
  usage: TokenUsage;
  latencyMs: number;
  traceId?: string;
}

/** One finished worker step, as the CLI and the UI receive it. */
export type CampaignStep =
  | { node: "icp_parser"; icp: Icp }
  | { node: "prospector"; prospect: ProspectResult }
  | { node: "researcher"; domain: string; attempt: number; outcome: ResearchOutcome }
  | { node: "scorer"; leads: LeadAssessment[] }
  | { node: "copywriter"; domain: string; outcome: OutreachOutcome }
  | { node: "approval"; decisions: ApprovalResponse }
  | { node: "sender"; delivery: Record<string, DeliveryOutcome> }
  | { node: "learner"; learned: LearnedPreference[]; error?: string };

/** What a worker reports while it runs (LangGraph's custom stream). */
export type CampaignProgress =
  | { kind: "started"; node: "icp_parser" | "prospector" | "scorer" | "sender" | "learner" }
  | { kind: "started"; node: "researcher"; domain: string; attempt: number }
  | { kind: "started"; node: "copywriter"; domain: string }
  | { kind: "tool"; node: "prospector"; activity: ToolActivity }
  | { kind: "tool"; node: "researcher"; domain: string; attempt: number; activity: ToolActivity }
  | { kind: "tool"; node: "sender"; domain: string; activity: ToolActivity }
  | { kind: "writing"; domain: string; progress: WritingProgress };

/** Who's watching a run: finished steps, and progress from inside the workers. */
export interface CampaignObserver {
  onStep?(step: CampaignStep): void;
  onProgress?(progress: CampaignProgress): void;
}

/** A failed research run is retried once. */
export const MAX_RESEARCH_ATTEMPTS = 2;

const CampaignState = Annotation.Root({
  request: Annotation<string>(),
  /** Set at the start: whether qualified leads get an email. */
  writeEmails: Annotation<boolean>({ reducer: (_, next) => next, default: () => false }),
  icp: Annotation<Icp | undefined>({ reducer: (_, next) => next, default: () => undefined }),
  prospect: Annotation<ProspectResult | undefined>({
    reducer: (_, next) => next,
    default: () => undefined,
  }),
  research: Annotation<Record<string, ResearchOutcome>>({
    reducer: (a, b) => ({ ...a, ...b }),
    default: () => ({}),
  }),
  attempts: Annotation<Record<string, number>>({
    reducer: (a, b) => ({ ...a, ...b }),
    default: () => ({}),
  }),
  leads: Annotation<LeadAssessment[] | undefined>({
    reducer: (_, next) => next,
    default: () => undefined,
  }),
  outreach: Annotation<Record<string, OutreachOutcome>>({
    reducer: (a, b) => ({ ...a, ...b }),
    default: () => ({}),
  }),
  /** Set at the start: whether the rep reviews the emails before anything is sent. */
  reviewEmails: Annotation<boolean>({ reducer: (_, next) => next, default: () => false }),
  decisions: Annotation<ApprovalResponse | undefined>({
    reducer: (_, next) => next,
    default: () => undefined,
  }),
  delivery: Annotation<Record<string, DeliveryOutcome> | undefined>({
    reducer: (_, next) => next,
    default: () => undefined,
  }),
  learned: Annotation<LearnedPreference[] | undefined>({
    reducer: (_, next) => next,
    default: () => undefined,
  }),
  learnError: Annotation<string | undefined>({
    reducer: (_, next) => next,
    default: () => undefined,
  }),
  usage: Annotation<TokenUsage>({
    reducer: addUsage,
    default: () => ({ inputTokens: 0, outputTokens: 0 }),
  }),
});
type State = typeof CampaignState.State;
type Update = typeof CampaignState.Update;

/** What the supervisor hands one research worker. */
interface ResearchTask {
  domain: string;
  attempt: number;
}

/** What the supervisor hands one copywriter. */
interface WritingTask {
  domain: string;
}

/** The emails that were written, by domain. */
function writtenEmails(outreach: Record<string, OutreachOutcome>): Record<string, OutreachResult> {
  return Object.fromEntries(
    Object.entries(outreach).flatMap(([domain, o]) =>
      o.status === "done" ? [[domain, o.result]] : [],
    ),
  );
}

/** The supervisor's decision: the next worker(s), or the end. Exported for tests. */
export function nextStep(
  state: State,
):
  "icp_parser" | "prospector" | "scorer" | "approval" | "sender" | "learner" | typeof END | Send[] {
  if (!state.icp) return "icp_parser";
  if (!state.prospect) return "prospector";
  const pending = state.prospect.candidates.filter((candidate) => {
    const outcome = state.research[candidate.domain];
    const attempts = state.attempts[candidate.domain] ?? 0;
    return !outcome || (outcome.status === "failed" && attempts < MAX_RESEARCH_ATTEMPTS);
  });
  if (pending.length > 0) {
    return pending.map(
      (candidate) =>
        new Send("researcher", {
          domain: candidate.domain,
          attempt: (state.attempts[candidate.domain] ?? 0) + 1,
        } satisfies ResearchTask),
    );
  }
  if (!state.leads) return "scorer";
  if (state.writeEmails) {
    const unwritten = state.leads.filter(
      (lead) => lead.status === "qualified" && !state.outreach[lead.domain],
    );
    if (unwritten.length > 0) {
      return unwritten.map(
        (lead) => new Send("copywriter", { domain: lead.domain } satisfies WritingTask),
      );
    }
  }
  // Human review: wait for the rep, send what they approved, learn from what they changed.
  if (state.reviewEmails && Object.keys(writtenEmails(state.outreach)).length > 0) {
    if (!state.decisions) return "approval";
    if (!state.delivery) return "sender";
    if (!state.learned) return "learner";
  }
  return END;
}

/** Sends progress on LangGraph's custom stream (a no-op when nobody streams "custom"). */
function reporter(config?: LangGraphRunnableConfig) {
  return (progress: CampaignProgress) => config?.writer?.(progress);
}

export function createCampaignGraph(options: CampaignOptions) {
  async function parseIcpNode(state: State, config?: LangGraphRunnableConfig): Promise<Update> {
    reporter(config)({ kind: "started", node: "icp_parser" });
    const generation = startObservation(
      "parse ICP",
      { input: state.request, model: options.provider.modelFor("fast") },
      { asType: "generation" },
    );
    const parsed = await parseIcp(options.provider, state.request);
    generation
      .update({
        output: parsed.object,
        usageDetails: { input: parsed.usage.inputTokens, output: parsed.usage.outputTokens },
      })
      .end();
    return { icp: parsed.object, usage: parsed.usage };
  }

  async function prospectNode(state: State, config?: LangGraphRunnableConfig): Promise<Update> {
    const report = reporter(config);
    report({ kind: "started", node: "prospector" });
    const result = await prospect({
      tools: observeTools(
        options.tools,
        (activity) => report({ kind: "tool", node: "prospector", activity }),
        "prospector",
      ),
      icp: state.icp!,
      asOf: options.asOf,
      compliance: observeCompliance(
        options.compliance,
        (activity) => report({ kind: "tool", node: "prospector", activity }),
        "prospector",
      ),
      ...(options.signal && { signal: options.signal }),
      maxCompanies: options.maxCompanies,
    });
    return { prospect: result };
  }

  async function researchNode(
    task: ResearchTask,
    config?: LangGraphRunnableConfig,
  ): Promise<Update> {
    const report = reporter(config);
    const { domain, attempt } = task;
    report({ kind: "started", node: "researcher", domain, attempt });
    try {
      const result = await researchCompany({
        ...options.research,
        provider: options.provider,
        tools: observeTools(
          options.tools,
          (activity) => report({ kind: "tool", node: "researcher", domain, attempt, activity }),
          `${domain}-${attempt}`,
        ),
        seller: options.seller,
        domain: task.domain,
        alsoRead: options.alsoRead?.[task.domain],
      });
      return {
        research: { [task.domain]: { status: "done", result } },
        attempts: { [task.domain]: task.attempt },
        usage: result.usage,
      };
    } catch (error) {
      return {
        research: {
          [task.domain]: {
            status: "failed",
            error: error instanceof Error ? error.message : String(error),
          },
        },
        attempts: { [task.domain]: task.attempt },
      };
    }
  }

  function scoreNode(state: State, config?: LangGraphRunnableConfig): Update {
    reporter(config)({ kind: "started", node: "scorer" });
    const leads = state.prospect!.candidates.flatMap((candidate) => {
      const outcome = state.research[candidate.domain];
      if (outcome?.status !== "done") {
        return [
          {
            domain: candidate.domain,
            companyName: candidate.name,
            status: "disqualified" as const,
            score: 0,
            items: [],
            reasons: [`Research failed: ${outcome?.error ?? "not run"}`],
          },
        ];
      }
      return [
        scoreLead({
          icp: state.icp!,
          seller: options.seller,
          asOf: options.asOf,
          candidate,
          research: outcome.result,
        }),
      ];
    });
    leads.sort(
      (a, b) =>
        Number(b.status === "qualified") - Number(a.status === "qualified") || b.score - a.score,
    );
    startObservation(
      "score leads",
      {
        input: { companies: leads.length },
        output: leads.map((l) => ({
          domain: l.domain,
          status: l.status,
          score: l.score,
          reasons: l.reasons,
        })),
      },
      { asType: "evaluator" },
    ).end();
    return { leads };
  }

  /** Needs the state (the request, the research), which a Send payload doesn't carry. */
  async function copywriterNode(
    task: WritingTask & { state: State },
    config?: LangGraphRunnableConfig,
  ): Promise<Update> {
    const { state, domain } = task;
    const report = reporter(config);
    report({ kind: "started", node: "copywriter", domain });
    const research = state.research[domain];
    const candidate = state.prospect?.candidates.find((c) => c.domain === domain);
    try {
      if (!options.outreach || research?.status !== "done" || !candidate) {
        throw new Error("No research to write from.");
      }
      const result = await writeOutreach({
        provider: options.provider,
        retriever: options.outreach.retriever,
        seller: options.seller,
        request: state.request,
        candidate,
        research: research.result,
        maxDrafts: options.outreach.maxDrafts,
        preferences: options.outreach.preferences,
        onProgress: (progress) => report({ kind: "writing", domain, progress }),
      });
      return { outreach: { [domain]: { status: "done", result } }, usage: result.usage };
    } catch (error) {
      return {
        outreach: {
          [domain]: {
            status: "failed",
            error: error instanceof Error ? error.message : String(error),
          },
        },
      };
    }
  }

  /**
   * Human in the loop: pauses the run until the rep decides about every email. interrupt()
   * stops the graph here and the checkpointer keeps its state; when the run is resumed with the
   * rep's decisions, LangGraph runs this node again and interrupt() returns them.
   */
  function approvalNode(state: State): Update {
    const request = approvalRequest(writtenEmails(state.outreach), options.review!.contactFor);
    const response: unknown = interrupt(request);
    return { decisions: acceptedDecisions(response, request) };
  }

  async function senderNode(state: State, config?: LangGraphRunnableConfig): Promise<Update> {
    const report = reporter(config);
    report({ kind: "started", node: "sender" });
    const delivery = await sendApproved({
      emails: writtenEmails(state.outreach),
      decisions: state.decisions ?? {},
      review: options.review!,
      compliance: options.compliance,
      skipExisting: state.icp!.excludeCrmAccounts,
      threadId: config?.configurable?.thread_id as string | undefined,
      onActivity: (domain, activity) => report({ kind: "tool", node: "sender", domain, activity }),
    });
    return { delivery };
  }

  /** Long-term memory: turns the rep's edits and rejections into preferences for next time. */
  async function learnerNode(state: State, config?: LangGraphRunnableConfig): Promise<Update> {
    reporter(config)({ kind: "started", node: "learner" });
    const store = options.review?.preferences;
    const feedback = reviewFeedback(writtenEmails(state.outreach), state.decisions ?? {});
    if (!store || feedback.length === 0) return { learned: [] };
    try {
      const known = (await store.recall(options.seller.id, 50)).map((p) => p.content);
      const { preferences, usage } = await learnPreferences(options.provider, {
        seller: options.seller,
        feedback,
        known,
      });
      const saved = await store.remember(
        options.seller.id,
        preferences.map((content) => ({
          content,
          source: {
            threadId: config?.configurable?.thread_id,
            from: feedback.map((f) => ({ domain: f.domain, kind: f.kind })),
          },
        })),
      );
      return { learned: saved.map(({ id, content }) => ({ id, content })), usage };
    } catch (error) {
      // The emails are already sent; a failed lesson mustn't fail the run.
      return { learned: [], learnError: error instanceof Error ? error.message : String(error) };
    }
  }

  /** Each copywriter gets the whole state plus its domain. */
  function route(state: State): ReturnType<typeof nextStep> {
    const step = nextStep(state);
    if (!Array.isArray(step)) return step;
    return step.map((send) =>
      send.node === "copywriter" ? new Send("copywriter", { ...send.args, state }) : send,
    );
  }

  return new StateGraph(CampaignState)
    .addNode("supervisor", () => ({}))
    .addNode("icp_parser", parseIcpNode)
    .addNode("prospector", prospectNode)
    .addNode("researcher", researchNode as unknown as (state: State) => Promise<Update>)
    .addNode("scorer", scoreNode)
    .addNode("copywriter", copywriterNode as unknown as (state: State) => Promise<Update>)
    .addNode("approval", approvalNode)
    .addNode("sender", senderNode)
    .addNode("learner", learnerNode)
    .addEdge(START, "supervisor")
    .addConditionalEdges("supervisor", route, [
      "icp_parser",
      "prospector",
      "researcher",
      "scorer",
      "copywriter",
      "approval",
      "sender",
      "learner",
      END,
    ])
    .addEdge("icp_parser", "supervisor")
    .addEdge("prospector", "supervisor")
    .addEdge("researcher", "supervisor")
    .addEdge("scorer", "supervisor")
    .addEdge("copywriter", "supervisor")
    .addEdge("approval", "supervisor")
    .addEdge("sender", "supervisor")
    .addEdge("learner", "supervisor")
    .compile({ name: "campaign-supervisor", checkpointer: options.checkpointer });
}

const NO_TRACE = /^0+$/;

/**
 * Graph steps: supervisor + worker per step, research retried at most once per company, one
 * copywriter step, then approval, sending and learning.
 */
function recursionLimit(maxCompanies: number): number {
  return 2 * (7 + MAX_RESEARCH_ATTEMPTS * maxCompanies) + 10;
}

export function campaignInput(request: string, writeEmails = false, reviewEmails = false): Update {
  return { request, writeEmails, reviewEmails };
}

export function finishCampaign(
  state: State,
  options: CampaignOptions,
  startedAt: number,
  run: { traceId?: string; threadId?: string; approval?: ApprovalRequest; resumed?: boolean } = {},
): CampaignResult {
  return {
    request: state.request,
    seller: options.seller.name,
    asOf: options.asOf,
    icp: state.icp!,
    prospect: state.prospect!,
    research: state.research,
    leads: state.leads ?? [],
    writeEmails: state.writeEmails ?? false,
    outreach: state.outreach ?? {},
    status: run.approval ? "awaiting_approval" : "completed",
    reviewEmails: state.reviewEmails ?? false,
    ...(run.approval && { approval: run.approval }),
    ...(state.decisions && { decisions: state.decisions }),
    ...(state.delivery && { delivery: state.delivery }),
    ...(state.learned && { learned: state.learned }),
    ...(state.learnError && { learnError: state.learnError }),
    ...(run.threadId && { threadId: run.threadId }),
    resumed: run.resumed ?? false,
    usage: state.usage,
    latencyMs: Math.round(performance.now() - startedAt),
    ...(run.traceId && !NO_TRACE.test(run.traceId) && { traceId: run.traceId }),
  };
}

/** Turns a graph update into the steps it reports (a research update can carry several). */
function toSteps(node: string, update: Update): CampaignStep[] {
  const u = update as Partial<State>;
  if (node === "icp_parser" && u.icp) return [{ node, icp: u.icp }];
  if (node === "prospector" && u.prospect) return [{ node, prospect: u.prospect }];
  if (node === "researcher" && u.research) {
    return Object.entries(u.research).map(([domain, outcome]) => ({
      node,
      domain,
      attempt: u.attempts?.[domain] ?? 1,
      outcome,
    }));
  }
  if (node === "scorer" && u.leads) return [{ node, leads: u.leads }];
  if (node === "copywriter" && u.outreach) {
    return Object.entries(u.outreach).map(([domain, outcome]) => ({ node, domain, outcome }));
  }
  if (node === "approval" && u.decisions) return [{ node, decisions: u.decisions }];
  if (node === "sender" && u.delivery) return [{ node, delivery: u.delivery }];
  if (node === "learner" && u.learned) {
    return [{ node, learned: u.learned, ...(u.learnError && { error: u.learnError }) }];
  }
  return [];
}

type CampaignGraph = ReturnType<typeof createCampaignGraph>;
type GraphInput = Parameters<CampaignGraph["stream"]>[0];

/** What a paused run is waiting for: the approval node's interrupt, if there is one. */
async function pendingApproval(
  graph: CampaignGraph,
  threadId: string | undefined,
): Promise<ApprovalRequest | undefined> {
  if (!threadId) return undefined;
  const snapshot = await graph.getState({ configurable: { thread_id: threadId } });
  const interrupts = snapshot.tasks.flatMap((task) => task.interrupts ?? []);
  return interrupts.find((i) => i.value && typeof i.value === "object" && "drafts" in i.value)
    ?.value as ApprovalRequest | undefined;
}

/** Streams the graph (a new run or a resumed one) to the observer and returns the result. */
async function execute(
  graph: CampaignGraph,
  input: GraphInput,
  initial: State,
  options: CampaignOptions,
  observer: CampaignObserver | ((step: CampaignStep) => void) | undefined,
  run: { traceId: string; threadId?: string; resumed: boolean },
): Promise<CampaignResult> {
  const started = performance.now();
  // Called as methods (not destructured), so an observer class keeps its `this`.
  const watcher: CampaignObserver =
    typeof observer === "function" ? { onStep: observer } : (observer ?? {});
  let state = initial;
  const stream = await graph.stream(input, {
    streamMode: ["updates", "values", "custom"],
    maxConcurrency: options.concurrency ?? 2,
    recursionLimit: recursionLimit(options.maxCompanies ?? 5),
    signal: options.signal,
    ...(run.threadId && { configurable: { thread_id: run.threadId } }),
  });
  for await (const [mode, chunk] of stream) {
    if (mode === "values") {
      // When the graph pauses, "values" ends with a chunk holding only the interrupt.
      if (!(chunk && typeof chunk === "object" && "__interrupt__" in chunk)) state = chunk as State;
    } else if (mode === "custom") {
      watcher.onProgress?.(chunk as CampaignProgress);
    } else if (watcher.onStep) {
      for (const [node, update] of Object.entries(chunk as Record<string, Update>)) {
        for (const step of toSteps(node, update)) watcher.onStep(step);
      }
    }
  }
  const approval = await pendingApproval(graph, run.threadId);
  return finishCampaign(state, options, started, { ...run, approval });
}

function summarize(result: CampaignResult): Record<string, unknown> {
  return {
    status: result.status,
    qualified: result.leads.filter((l) => l.status === "qualified").map((l) => l.domain),
    disqualified: result.leads.filter((l) => l.status === "disqualified").map((l) => l.domain),
    excluded: result.prospect.excluded.map((e) => e.candidate.domain),
    emails: Object.fromEntries(
      Object.entries(result.outreach).map(([domain, o]) => [
        domain,
        result.delivery?.[domain]?.status ?? (o.status === "done" ? o.result.status : "failed"),
      ]),
    ),
  };
}

function checkReviewSetup(options: CampaignOptions): void {
  if (options.review && !options.checkpointer) {
    throw new Error("Reviewing emails needs a checkpointer, to keep the paused run.");
  }
}

/**
 * Runs a campaign. The observer hears each finished step and the workers' progress as it
 * happens, which is how the CLI and the UI show a run live (a plain function gets the finished
 * steps only). With `review`, the result is "awaiting_approval": call resumeCampaign with the
 * rep's decisions to finish it.
 */
export async function runCampaign(
  request: string,
  options: CampaignOptions,
  observer?: CampaignObserver | ((step: CampaignStep) => void),
): Promise<CampaignResult> {
  checkReviewSetup(options);
  const graph = createCampaignGraph(options);
  const threadId = options.checkpointer ? (options.threadId ?? crypto.randomUUID()) : undefined;
  return propagateAttributes(
    {
      traceName: "run-campaign",
      tags: ["campaign", options.seller.id, options.provider.id],
      metadata: { seller: options.seller.name, ...(threadId && { threadId }) },
    },
    () =>
      startActiveObservation(
        "run-campaign",
        async (span) => {
          span.update({ input: { request, seller: options.seller.name } });
          const input = campaignInput(
            request,
            options.outreach !== undefined,
            options.review !== undefined,
          );
          const result = await execute(graph, input, { ...input } as State, options, observer, {
            traceId: span.traceId,
            threadId,
            resumed: false,
          });
          span.update({ output: summarize(result) });
          return result;
        },
        { asType: "chain" },
      ),
  );
}

/** A saved run as it stands, or undefined when the checkpointer has no such thread. */
export async function loadCampaign(
  threadId: string,
  options: CampaignOptions,
): Promise<CampaignResult | undefined> {
  checkReviewSetup(options);
  const graph = createCampaignGraph(options);
  const snapshot = await graph.getState({ configurable: { thread_id: threadId } });
  const state = snapshot.values as State | undefined;
  if (!state?.request || !state.prospect) return undefined;
  const approval = await pendingApproval(graph, threadId);
  return {
    ...finishCampaign(state, options, performance.now(), { threadId, approval }),
    latencyMs: 0,
  };
}

/**
 * Continues a run paused for review with the rep's decisions (by domain): sends what they
 * approved and learns from what they changed. The rest of the run comes from the checkpoint.
 */
export async function resumeCampaign(
  threadId: string,
  decisions: ApprovalResponse,
  options: CampaignOptions,
  observer?: CampaignObserver | ((step: CampaignStep) => void),
): Promise<CampaignResult> {
  checkReviewSetup(options);
  const graph = createCampaignGraph(options);
  const config = { configurable: { thread_id: threadId } };
  const snapshot = await graph.getState(config);
  if (!(await pendingApproval(graph, threadId))) {
    throw new Error(`Campaign ${threadId} isn't waiting for a review.`);
  }
  return propagateAttributes(
    {
      traceName: "resume-campaign",
      tags: ["campaign", "review", options.seller.id, options.provider.id],
      metadata: { seller: options.seller.name, threadId },
    },
    () =>
      startActiveObservation(
        "resume-campaign",
        async (span) => {
          span.update({ input: { threadId, decisions } });
          const result = await execute(
            graph,
            new Command<ApprovalResponse, Update, "supervisor">({ resume: decisions }),
            snapshot.values as State,
            options,
            observer,
            { traceId: span.traceId, threadId, resumed: true },
          );
          span.update({ output: summarize(result) });
          return result;
        },
        { asType: "chain" },
      ),
  );
}
