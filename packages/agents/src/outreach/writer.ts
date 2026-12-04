/**
 * The outreach writer for one lead: retrieval-augmented drafting with a reflection loop
 * (evaluator-optimizer), as a LangGraph subgraph.
 *
 *   START -> retrieve -> draft -> review --passed--> END
 *                          ^         |
 *                          +--fix----+  (at most MAX_DRAFTS drafts, then flagged for a human)
 *
 * - retrieve: hybrid search + rerank over the seller's case studies (rag/retriever.ts).
 * - draft:    the copywriter writes, or rewrites with the list of problems to fix.
 * - review:   rule checks in code first; only a draft that passes them goes to the LLM critic.
 *
 * An email that still fails after the last rewrite isn't dropped: it's "flagged", so the human
 * reviewer (day 5) sees it with the critic's notes instead of a polished-looking bad email.
 */
import { Annotation, END, START, StateGraph } from "@langchain/langgraph";
import { startActiveObservation, startObservation } from "@langfuse/tracing";
import { addUsage, type LLMProvider, type TokenUsage } from "@signalpulse/llm";

import type { Candidate } from "../campaign/prospect";
import { caseStudyQuery } from "../rag/query";
import type { CaseStudyRetriever, RetrievalResult, RetrievedCaseStudy } from "../rag/retriever";
import type { ResearchResult } from "../research/agent";
import type { SellerProfile } from "../seller";
import { checkEmail, type EmailDraft, type RuleIssue } from "./checks";
import {
  critiqueEmail,
  draftEmail,
  problemsToFix,
  type Critique,
  type WritingContext,
} from "./copywriter";
import { leadFacts, type Fact } from "./facts";

/** First draft plus two rewrites. */
export const MAX_DRAFTS = 3;

export interface ReviewRound {
  draft: EmailDraft;
  /** Rule violations found in code. */
  issues: RuleIssue[];
  /** The LLM critic's verdict; absent when the rules already failed the draft. */
  critique?: Critique;
  passed: boolean;
}

export interface OutreachResult {
  domain: string;
  companyName: string;
  /** "ready": passed every check. "flagged": failed after the last rewrite; a human must fix it. */
  status: "ready" | "flagged";
  /** The final draft. */
  email: EmailDraft;
  /** The case study the final draft cites. */
  caseStudy?: RetrievedCaseStudy;
  facts: Fact[];
  retrieval: RetrievalResult;
  rounds: ReviewRound[];
  model: string;
  usage: TokenUsage;
  latencyMs: number;
}

export interface OutreachOptions {
  provider: LLMProvider;
  retriever: CaseStudyRetriever;
  seller: SellerProfile;
  /** The rep's request. */
  request: string;
  candidate: Candidate;
  research: ResearchResult;
  maxDrafts?: number;
  /** How the rep likes emails written (memory/), for the copywriter and the critic. */
  preferences?: string[];
  /** Called after each step, so a UI can show the email taking shape. */
  onProgress?: (progress: WritingProgress) => void;
}

/** What the writer just did. `draft` counts from 1. */
export type WritingProgress =
  | { stage: "retrieved"; retrieval: RetrievalResult }
  | { stage: "drafted"; draft: number; email: EmailDraft }
  | { stage: "reviewed"; draft: number; round: ReviewRound };

const OutreachState = Annotation.Root({
  retrieval: Annotation<RetrievalResult | undefined>({
    reducer: (_, next) => next,
    default: () => undefined,
  }),
  rounds: Annotation<ReviewRound[]>({ reducer: (a, b) => a.concat(b), default: () => [] }),
  /** The draft waiting for review. */
  pending: Annotation<EmailDraft | undefined>({
    reducer: (_, next) => next,
    default: () => undefined,
  }),
  model: Annotation<string>({ reducer: (_, next) => next, default: () => "" }),
  usage: Annotation<TokenUsage>({
    reducer: addUsage,
    default: () => ({ inputTokens: 0, outputTokens: 0 }),
  }),
});
type State = typeof OutreachState.State;
type Update = typeof OutreachState.Update;

/** After a review: done, or back to the copywriter. Exported for tests. */
export function afterReview(state: State, maxDrafts: number): "draft" | typeof END {
  const last = state.rounds.at(-1);
  return last?.passed || state.rounds.length >= maxDrafts ? END : "draft";
}

export function createOutreachGraph(
  options: OutreachOptions,
  context: Omit<WritingContext, "caseStudies">,
) {
  const maxDrafts = options.maxDrafts ?? MAX_DRAFTS;
  const writing = (state: State): WritingContext => ({
    ...context,
    caseStudies: state.retrieval!.caseStudies,
  });

  async function retrieveNode(): Promise<Update> {
    const query = caseStudyQuery(options.candidate, options.research);
    const retrieval = await options.retriever.retrieve(query);
    if (retrieval.caseStudies.length === 0) {
      throw new Error("No case studies to cite. Index them first with `pnpm rag index`.");
    }
    options.onProgress?.({ stage: "retrieved", retrieval });
    return { retrieval, usage: retrieval.usage };
  }

  async function draftNode(state: State): Promise<Update> {
    const last = state.rounds.at(-1);
    const revision = last && {
      draft: last.draft,
      problems: problemsToFix(last.issues, last.critique),
    };
    const generation = startObservation(
      revision ? `rewrite email (draft ${state.rounds.length + 1})` : "draft email",
      {
        input: revision ?? { facts: context.facts.length },
        model: options.provider.modelFor("strong"),
      },
      { asType: "generation" },
    );
    const { draft, usage, model } = await draftEmail(options.provider, writing(state), revision);
    generation
      .update({
        output: draft,
        usageDetails: { input: usage.inputTokens, output: usage.outputTokens },
      })
      .end();
    options.onProgress?.({ stage: "drafted", draft: state.rounds.length + 1, email: draft });
    return { pending: draft, usage, model };
  }

  async function reviewNode(state: State): Promise<Update> {
    const draft = state.pending!;
    const ctx = writing(state);
    const issues = checkEmail(draft, ctx);
    const reviewed = (round: ReviewRound) =>
      options.onProgress?.({ stage: "reviewed", draft: state.rounds.length + 1, round });
    startObservation(
      "email rule checks",
      { input: draft, output: issues, level: issues.length ? "WARNING" : "DEFAULT" },
      { asType: "guardrail" },
    ).end();
    if (issues.length > 0) {
      const round: ReviewRound = { draft, issues, passed: false };
      reviewed(round);
      return { rounds: [round], pending: undefined };
    }
    const { critique, usage } = await critiqueEmail(options.provider, ctx, draft);
    startObservation(
      "email critic",
      { input: draft, output: critique },
      { asType: "evaluator" },
    ).end();
    const round: ReviewRound = { draft, issues, critique, passed: critique.passed };
    reviewed(round);
    return { rounds: [round], pending: undefined, usage };
  }

  return (
    new StateGraph(OutreachState)
      .addNode("retrieve", retrieveNode)
      .addNode("draft", draftNode)
      .addNode("review", reviewNode)
      .addEdge(START, "retrieve")
      .addEdge("retrieve", "draft")
      .addEdge("draft", "review")
      .addConditionalEdges("review", (state) => afterReview(state, maxDrafts), ["draft", END])
      // Runs inside a campaign node: the campaign's checkpoints cover it, so it keeps none of its own.
      .compile({ name: "outreach-writer", checkpointer: false })
  );
}

/** Writes (and reviews) the email for one qualified lead. */
export async function writeOutreach(options: OutreachOptions): Promise<OutreachResult> {
  const started = performance.now();
  const companyName = options.research.report?.companyName ?? options.candidate.name;
  const facts = leadFacts(options.research);
  const context = {
    seller: options.seller,
    request: options.request,
    companyName,
    facts,
    preferences: options.preferences,
  };
  const graph = createOutreachGraph(options, context);

  return startActiveObservation(
    `write outreach: ${options.candidate.domain}`,
    async (span) => {
      span.update({ input: { domain: options.candidate.domain, facts: facts.length } });
      const state = (await graph.invoke(
        {},
        { recursionLimit: 4 + 2 * (options.maxDrafts ?? MAX_DRAFTS) },
      )) as State;
      const last = state.rounds.at(-1)!;
      const result: OutreachResult = {
        domain: options.candidate.domain,
        companyName,
        status: last.passed ? "ready" : "flagged",
        email: last.draft,
        caseStudy: state.retrieval!.caseStudies.find((s) => s.slug === last.draft.caseStudy),
        facts,
        retrieval: state.retrieval!,
        rounds: state.rounds,
        model: state.model,
        usage: state.usage,
        latencyMs: Math.round(performance.now() - started),
      };
      span.update({
        output: { status: result.status, drafts: result.rounds.length, email: result.email },
      });
      return result;
    },
    { asType: "agent" },
  );
}
