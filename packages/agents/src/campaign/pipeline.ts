/**
 * A campaign: the rep's request in, scored leads and draft emails out. A supervisor graph in
 * LangGraph, where every worker reports back to the supervisor and the supervisor decides what
 * runs next:
 *
 *                 ┌──────────────► icp_parser ────────┐
 *                 │ ┌────────────► prospector ────────┤
 *   START ─► supervisor ─(Send ×N)─► researcher ×N ───┤ (in parallel, one per company)
 *                 │ ├────────────► scorer ────────────┤
 *                 │ └─(Send ×M)──► copywriter ×M ─────┤ (one per qualified lead)
 *                 └─► END  ◄──────────────────────────┘ (each worker returns to supervisor)
 *
 * The supervisor's routing is code, not a model: which step comes next is a cheap, testable
 * decision. Models do the judgment work inside the workers (parsing the request, researching,
 * writing). A research run that fails (quota, outage) is retried once before the company is
 * dropped. The copywriter (outreach/writer.ts) is itself a small graph: retrieve case studies,
 * draft, review, rewrite.
 */
import { Annotation, END, Send, START, StateGraph } from "@langchain/langgraph";
import { propagateAttributes, startActiveObservation, startObservation } from "@langfuse/tracing";
import { addUsage, type LLMProvider, type TokenUsage } from "@signalpulse/llm";

import { parseIcp } from "../icp/parse-icp";
import type { Icp } from "../icp/schema";
import { writeOutreach, type OutreachResult } from "../outreach/writer";
import type { CaseStudyRetriever } from "../rag/retriever";
import { researchCompany, type ResearchOptions, type ResearchResult } from "../research/agent";
import type { ResearchTools } from "../research/mcp-tools";
import type { SellerProfile } from "../seller";
import type { Crm } from "./crm";
import { prospect, type ProspectResult } from "./prospect";
import { scoreLead, type LeadAssessment } from "./score";

export type ResearchOutcome =
  { status: "done"; result: ResearchResult } | { status: "failed"; error: string };

export type OutreachOutcome =
  { status: "done"; result: OutreachResult } | { status: "failed"; error: string };

export interface CampaignOptions {
  provider: LLMProvider;
  tools: ResearchTools;
  crm: Crm;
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
  outreach?: { retriever: CaseStudyRetriever; maxDrafts?: number };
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
  usage: TokenUsage;
  latencyMs: number;
  traceId?: string;
}

/** One finished worker step, as the CLI and (day 4) the UI receive it. */
export type CampaignStep =
  | { node: "icp_parser"; icp: Icp }
  | { node: "prospector"; prospect: ProspectResult }
  | { node: "researcher"; domain: string; outcome: ResearchOutcome }
  | { node: "scorer"; leads: LeadAssessment[] }
  | { node: "copywriter"; domain: string; outcome: OutreachOutcome };

const MAX_RESEARCH_ATTEMPTS = 2;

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

/** The supervisor's decision: the next worker(s), or the end. Exported for tests. */
export function nextStep(
  state: State,
): "icp_parser" | "prospector" | "scorer" | typeof END | Send[] {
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
  return END;
}

export function createCampaignGraph(options: CampaignOptions) {
  async function parseIcpNode(state: State): Promise<Update> {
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

  async function prospectNode(state: State): Promise<Update> {
    const result = await prospect({
      tools: options.tools,
      icp: state.icp!,
      asOf: options.asOf,
      crm: options.crm,
      maxCompanies: options.maxCompanies,
    });
    return { prospect: result };
  }

  async function researchNode(task: ResearchTask): Promise<Update> {
    try {
      const result = await researchCompany({
        ...options.research,
        provider: options.provider,
        tools: options.tools,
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

  function scoreNode(state: State): Update {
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
  async function copywriterNode(task: WritingTask & { state: State }): Promise<Update> {
    const { state, domain } = task;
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
    .addEdge(START, "supervisor")
    .addConditionalEdges("supervisor", route, [
      "icp_parser",
      "prospector",
      "researcher",
      "scorer",
      "copywriter",
      END,
    ])
    .addEdge("icp_parser", "supervisor")
    .addEdge("prospector", "supervisor")
    .addEdge("researcher", "supervisor")
    .addEdge("scorer", "supervisor")
    .addEdge("copywriter", "supervisor")
    .compile({ name: "campaign-supervisor" });
}

const NO_TRACE = /^0+$/;

/**
 * Graph steps: supervisor + worker per step, research retried at most once per company, then
 * one copywriter step.
 */
function recursionLimit(maxCompanies: number): number {
  return 2 * (4 + MAX_RESEARCH_ATTEMPTS * maxCompanies) + 10;
}

export function campaignInput(request: string, writeEmails = false): Update {
  return { request, writeEmails };
}

export function finishCampaign(
  state: State,
  options: CampaignOptions,
  startedAt: number,
  traceId?: string,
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
    usage: state.usage,
    latencyMs: Math.round(performance.now() - startedAt),
    ...(traceId && !NO_TRACE.test(traceId) && { traceId }),
  };
}

/** Turns a graph update into the steps it reports (a research update can carry several). */
function toSteps(node: string, update: Update): CampaignStep[] {
  const u = update as Partial<State>;
  if (node === "icp_parser" && u.icp) return [{ node, icp: u.icp }];
  if (node === "prospector" && u.prospect) return [{ node, prospect: u.prospect }];
  if (node === "researcher" && u.research) {
    return Object.entries(u.research).map(([domain, outcome]) => ({ node, domain, outcome }));
  }
  if (node === "scorer" && u.leads) return [{ node, leads: u.leads }];
  if (node === "copywriter" && u.outreach) {
    return Object.entries(u.outreach).map(([domain, outcome]) => ({ node, domain, outcome }));
  }
  return [];
}

/**
 * Runs a campaign end to end. `onStep` is called as each worker finishes, which is how the CLI
 * (and, on day 4, the UI) shows progress live.
 */
export async function runCampaign(
  request: string,
  options: CampaignOptions,
  onStep?: (step: CampaignStep) => void,
): Promise<CampaignResult> {
  const graph = createCampaignGraph(options);
  const started = performance.now();
  return propagateAttributes(
    {
      traceName: "run-campaign",
      tags: ["campaign", options.seller.id, options.provider.id],
      metadata: { seller: options.seller.name },
    },
    () =>
      startActiveObservation(
        "run-campaign",
        async (span) => {
          span.update({ input: { request, seller: options.seller.name } });
          const input = campaignInput(request, options.outreach !== undefined);
          let state = { ...input } as State;
          const stream = await graph.stream(input, {
            streamMode: ["updates", "values"],
            maxConcurrency: options.concurrency ?? 2,
            recursionLimit: recursionLimit(options.maxCompanies ?? 5),
          });
          for await (const [mode, chunk] of stream) {
            if (mode === "values") {
              state = chunk as State;
            } else if (onStep) {
              for (const [node, update] of Object.entries(chunk as Record<string, Update>)) {
                for (const step of toSteps(node, update)) onStep(step);
              }
            }
          }
          const result = finishCampaign(state, options, started, span.traceId);
          span.update({
            output: {
              qualified: result.leads.filter((l) => l.status === "qualified").map((l) => l.domain),
              disqualified: result.leads
                .filter((l) => l.status === "disqualified")
                .map((l) => l.domain),
              excluded: result.prospect.excluded.map((e) => e.candidate.domain),
              emails: Object.fromEntries(
                Object.entries(result.outreach).map(([domain, o]) => [
                  domain,
                  o.status === "done" ? o.result.status : "failed",
                ]),
              ),
            },
          });
          return result;
        },
        { asType: "chain" },
      ),
  );
}
