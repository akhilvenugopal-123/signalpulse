/**
 * A campaign as an AG-UI event stream. The pipeline reports finished steps and progress from
 * inside its workers; this maps them onto the protocol:
 *
 *   RUN_STARTED, STATE_SNAPSHOT        the run begins with an empty board
 *   STEP_STARTED / STEP_FINISHED       the supervisor's own steps: icp_parser, prospector, scorer
 *   SUBAGENT_STARTED / _FINISHED       each research attempt and each copywriter, in parallel
 *   TOOL_CALL_START/ARGS/END/RESULT    every MCP tool call (and the case study search),
 *                                      tagged with the subagent that made it
 *   STATE_DELTA                        JSON Patch on the shared state: the lead cards fill in
 *   TEXT_MESSAGE_START/CONTENT/END     the supervisor narrating what it decided
 *   RUN_FINISHED / RUN_ERROR           how it ended, with token usage
 *
 * Human review: a run that pauses for the rep ends with RUN_FINISHED and an "interrupt" outcome,
 * one interrupt per email. The client answers in a new run on the same thread, with a resume
 * entry per interrupt; that run rebuilds the board from the checkpoint, then streams the
 * sending (send_email tool calls) and what memory learned.
 *
 * Any AG-UI client can render it; apps/web renders it as live lead cards.
 */
import {
  EventType,
  type Event as AguiEvent,
  type JsonPatchOperation,
  type ResumeEntry,
} from "@ag-ui/core";
import { isLLMError } from "@signalpulse/llm";

import {
  loadCampaign,
  MAX_RESEARCH_ATTEMPTS,
  resumeCampaign,
  runCampaign,
  type CampaignObserver,
  type CampaignOptions,
  type CampaignProgress,
  type CampaignResult,
  type CampaignStep,
} from "../campaign/pipeline";
import type { Candidate } from "../campaign/prospect";
import type { ApprovalRequest, ApprovalResponse } from "../campaign/review";
import { QUALIFY_AT } from "../campaign/score";
import { describeIcp } from "../icp/describe";
import type { OutreachResult, ReviewRound, WritingProgress } from "../outreach/writer";
import type { RetrievedCaseStudy } from "../rag/retriever";
import type { ResearchResult } from "../research/agent";
import type { SellerProfile } from "../seller";
import { applyPatch, pointer } from "./patch";
import {
  APPROVAL_RESPONSE_SCHEMA,
  approvalInterruptId,
  describeToolCall,
  domainOfInterrupt,
  initialView,
  subagentRunId,
  type ApprovalView,
  type CampaignView,
  type CaseStudyView,
  type EmailView,
  type LeadView,
  type MemoryItem,
  type ReviewView,
} from "./view";

export interface CampaignStreamOptions {
  /** The conversation, which is also the LangGraph thread the run is checkpointed under. */
  threadId: string;
  runId: string;
  /** The rep's request (a resumed run takes it from the checkpoint). */
  request?: string;
  campaign: Omit<CampaignOptions, "signal" | "threadId">;
  /** Continue a run paused for review on this thread, with the rep's decisions. */
  resume?: ApprovalResponse;
  /** Show a run paused for review again, without running anything (the approval queue). */
  reopen?: boolean;
  /** The preferences the copywriter was given, to show on the board. */
  memory?: MemoryItem[];
  /** The test inbox's web UI, for "open the sent email" links. */
  mailbox?: string;
  /** Stops the run, e.g. when the browser disconnects. */
  signal?: AbortSignal;
  /** Saves the finished run and returns its id. */
  save?: (result: CampaignResult) => Promise<string>;
  /** Turns a trace id into a link. */
  traceUrl?: (traceId: string) => Promise<string | undefined>;
}

// --- view builders -------------------------------------------------------------------------

function money(amountUsd: number): string {
  const millions = amountUsd / 1_000_000;
  return millions >= 1 ? `$${Number(millions.toFixed(1))}M` : `$${Math.round(amountUsd / 1000)}K`;
}

function leadFromCandidate(candidate: Candidate): LeadView {
  const f = candidate.latestFunding;
  return {
    domain: candidate.domain,
    name: candidate.name,
    hq: candidate.hq,
    funding: `${f.round} · ${money(f.amountUsd)} · ${f.announcedOn}`,
    stage: "queued",
    toolCalls: 0,
  };
}

function researchFields(result: ResearchResult, seller: SellerProfile): Partial<LeadView> {
  const verified = result.checkedSignals.filter((c) => c.verdict.status === "verified");
  const criterion = (id: string) => seller.qualification.find((c) => c.id === id);
  const rulesOut = (id: string, answer: string) =>
    criterion(id)?.disqualifyIf.includes(answer) ?? false;
  return {
    summary: result.report?.summary,
    signals: verified.map(({ signal, sourceUrl }) => ({
      type: signal.type,
      summary: signal.summary,
      evidence: signal.evidence,
      url: sourceUrl,
      ...(signal.observedOn && { observedOn: signal.observedOn }),
    })),
    rejectedSignals: result.checkedSignals.length - verified.length,
    qualification: result.qualification.map((q) => ({
      id: q.id,
      // The topic the quote must mention doubles as the short name: "soc 2" -> "SOC 2".
      label: criterion(q.id)?.mentions[0]?.toUpperCase() ?? q.id,
      question: q.question,
      answer: q.answer,
      claimed: q.claimed,
      verified: q.verified,
      rulesOut: rulesOut(q.id, q.answer),
      ...(q.evidence && { evidence: q.evidence }),
      ...(q.sourceUrl && { url: q.sourceUrl }),
      ...(q.reason && { reason: q.reason }),
    })),
    injections: result.findings.map((f) => ({ rule: f.rule, ...(f.url && { url: f.url }) })),
    pagesRead: result.pagesRead.length,
  };
}

function caseStudyView(study: RetrievedCaseStudy): CaseStudyView {
  return {
    slug: study.slug,
    customer: study.customerName,
    title: study.title,
    ...(study.rerankReason && { reason: study.rerankReason }),
  };
}

function reviewView(draft: number, round: ReviewRound): ReviewView {
  return {
    draft,
    passed: round.passed,
    rules: round.issues.map((issue) => `${issue.rule}: ${issue.message}`),
    ...(round.critique && {
      scores: { ...round.critique.scores },
      feedback: round.critique.feedback,
    }),
  };
}

function emailView(result: OutreachResult): EmailView {
  return {
    stage: result.status,
    drafts: result.rounds.length,
    subject: result.email.subject,
    body: result.email.body,
    ...(result.caseStudy && { caseStudy: caseStudyView(result.caseStudy) }),
    options: result.retrieval.caseStudies.map(caseStudyView),
    reranked: result.retrieval.reranked,
    reviews: result.rounds.map((round, i) => reviewView(i + 1, round)),
    cites: result.facts.filter((f) => result.email.factIds.includes(f.id)).map((f) => f.summary),
  };
}

/** One AG-UI interrupt per email: what the paused run asks the rep. */
function approvalInterrupts(request: ApprovalRequest) {
  return request.drafts.map((draft) => ({
    id: approvalInterruptId(draft.domain),
    reason: "email_approval",
    message: draft.to
      ? `Send this email to ${draft.to.name}${draft.to.title ? `, ${draft.to.title}` : ""} at ${draft.companyName}?`
      : `${draft.companyName} has no contact, so this email can't be sent.`,
    responseSchema: APPROVAL_RESPONSE_SCHEMA,
    metadata: { domain: draft.domain, status: draft.status },
  }));
}

function duration(ms: number): string {
  const seconds = Math.round(ms / 1000);
  return seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// --- the mapper ----------------------------------------------------------------------------

/** Turns one run's steps and progress into AG-UI events, keeping the shared state in step. */
export class CampaignEvents implements CampaignObserver {
  view: CampaignView;
  private messages = 0;

  constructor(
    private readonly options: CampaignStreamOptions,
    private send: (event: AguiEvent) => void,
  ) {
    this.view = this.emptyView(options.request ?? "");
  }

  private emptyView(request: string): CampaignView {
    return {
      ...initialView(request, this.options.campaign.seller.name, QUALIFY_AT),
      ...(this.options.memory && { memory: { using: this.options.memory } }),
      ...(this.options.mailbox && { mailbox: this.options.mailbox }),
    };
  }

  /**
   * Rebuilds the board of a saved run, sending nothing: a resumed run starts from it. It replays
   * the run's steps through the same mapping as a live run.
   */
  restore(saved: CampaignResult): void {
    const send = this.send;
    this.send = () => {};
    try {
      this.view = this.emptyView(saved.request);
      this.onStep({ node: "icp_parser", icp: saved.icp });
      this.onStep({ node: "prospector", prospect: saved.prospect });
      for (const [domain, outcome] of Object.entries(saved.research)) {
        this.onStep({ node: "researcher", domain, attempt: 1, outcome });
      }
      this.onStep({ node: "scorer", leads: saved.leads });
      for (const [domain, outcome] of Object.entries(saved.outreach)) {
        this.onStep({ node: "copywriter", domain, outcome });
      }
      if (saved.approval) this.markPending(saved.approval);
    } finally {
      this.send = send;
    }
  }

  /** Each email waits for the rep, with the interrupt that asks about it. */
  private markPending(request: ApprovalRequest): void {
    this.patch(
      request.drafts.flatMap((draft) =>
        this.approvalOps(draft.domain, {
          status: "pending",
          to: draft.to,
          interruptId: approvalInterruptId(draft.domain),
        }),
      ),
    );
  }

  private approvalOps(domain: string, approval: ApprovalView): JsonPatchOperation[] {
    const email = this.view.leads[domain]?.email;
    return email ? this.fieldOps(["leads", domain, "email"], email, { approval }) : [];
  }

  private emit(event: AguiEvent): void {
    this.send({ ...event, timestamp: Date.now() });
  }

  private patch(ops: JsonPatchOperation[]): void {
    if (ops.length === 0) return;
    this.view = applyPatch(this.view, ops);
    this.emit({ type: EventType.STATE_DELTA, delta: ops });
  }

  /** Operations that set fields under one path; `undefined` removes a field that's there. */
  private fieldOps(path: string[], current: object | undefined, fields: object) {
    return Object.entries(fields).flatMap(([key, value]): JsonPatchOperation[] => {
      if (value !== undefined) return [{ op: "add", path: pointer(...path, key), value }];
      return current && Object.hasOwn(current, key)
        ? [{ op: "remove", path: pointer(...path, key) }]
        : [];
    });
  }

  private leadOps(domain: string, fields: Partial<LeadView>): JsonPatchOperation[] {
    const lead = this.view.leads[domain];
    return lead ? this.fieldOps(["leads", domain], lead, fields) : [];
  }

  private setLead(domain: string, fields: Partial<LeadView>): void {
    this.patch(this.leadOps(domain, fields));
  }

  private setEmail(domain: string, fields: Partial<EmailView>): void {
    const email = this.view.leads[domain]?.email;
    if (email) this.patch(this.fieldOps(["leads", domain, "email"], email, fields));
  }

  private name(domain: string): string {
    return this.view.leads[domain]?.name ?? domain;
  }

  /** The supervisor says something, as one complete assistant message. */
  private say(text: string): void {
    const messageId = `${this.options.runId}:message-${++this.messages}`;
    this.emit({ type: EventType.TEXT_MESSAGE_START, messageId, role: "assistant" });
    this.emit({ type: EventType.TEXT_MESSAGE_CONTENT, messageId, delta: text });
    this.emit({ type: EventType.TEXT_MESSAGE_END, messageId });
  }

  private toolCall(
    toolCallId: string,
    toolCallName: string,
    args: Record<string, unknown>,
    subagentRunId?: string,
  ): void {
    const sub = subagentRunId ? { subagentRunId } : {};
    this.emit({ type: EventType.TOOL_CALL_START, toolCallId, toolCallName, ...sub });
    this.emit({ type: EventType.TOOL_CALL_ARGS, toolCallId, delta: JSON.stringify(args), ...sub });
    this.emit({ type: EventType.TOOL_CALL_END, toolCallId, ...sub });
  }

  private toolResult(toolCallId: string, content: string, subagentRunId?: string): void {
    this.emit({
      type: EventType.TOOL_CALL_RESULT,
      messageId: `${toolCallId}:result`,
      toolCallId,
      content,
      role: "tool",
      ...(subagentRunId && { subagentRunId }),
    });
  }

  start(): void {
    const { threadId, runId } = this.options;
    this.emit({ type: EventType.RUN_STARTED, threadId, runId });
    this.emit({ type: EventType.STATE_SNAPSHOT, snapshot: this.view });
  }

  onProgress(progress: CampaignProgress): void {
    if (progress.kind === "writing") return this.onWriting(progress.domain, progress.progress);

    if (progress.kind === "started") {
      if (progress.node === "researcher") {
        const { domain, attempt } = progress;
        this.emit({
          type: EventType.SUBAGENT_STARTED,
          subagentRunId: subagentRunId("researcher", domain, attempt),
          name: "researcher",
          description: `Research ${this.name(domain)}${attempt > 1 ? ` (attempt ${attempt})` : ""}`,
        });
        this.setLead(domain, {
          stage: "researching",
          attempt,
          activity: "Starting",
          error: undefined,
        });
      } else if (progress.node === "copywriter") {
        const { domain } = progress;
        this.emit({
          type: EventType.SUBAGENT_STARTED,
          subagentRunId: subagentRunId("copywriter", domain),
          name: "copywriter",
          description: `Write the email to ${this.name(domain)}`,
        });
        this.setLead(domain, { email: { stage: "searching", drafts: 0, reviews: [] } });
      } else {
        this.emit({ type: EventType.STEP_STARTED, stepName: progress.node });
      }
      return;
    }

    if (progress.node === "sender") {
      const { activity } = progress;
      if (activity.phase === "start") {
        this.toolCall(activity.callId, activity.name, activity.args);
      } else {
        this.toolResult(
          activity.callId,
          activity.ok ? activity.summary : `Failed: ${activity.summary}`,
        );
      }
      return;
    }

    const { activity } = progress;
    const sub =
      progress.node === "researcher"
        ? subagentRunId("researcher", progress.domain, progress.attempt)
        : undefined;
    if (activity.phase === "start") {
      this.toolCall(activity.callId, activity.name, activity.args, sub);
      if (progress.node === "researcher") {
        const lead = this.view.leads[progress.domain];
        this.setLead(progress.domain, {
          activity: describeToolCall(activity.name, activity.args),
          toolCalls: (lead?.toolCalls ?? 0) + 1,
        });
      }
    } else {
      this.toolResult(
        activity.callId,
        activity.ok ? activity.summary : `Failed: ${activity.summary}`,
        sub,
      );
    }
  }

  private onWriting(domain: string, progress: WritingProgress): void {
    const sub = subagentRunId("copywriter", domain);
    if (progress.stage === "retrieved") {
      const { retrieval } = progress;
      const options = retrieval.caseStudies.map(caseStudyView);
      const callId = `${sub}:search_case_studies`;
      this.toolCall(callId, "search_case_studies", { query: retrieval.query }, sub);
      const order = retrieval.reranked
        ? "reranked"
        : retrieval.rerankError
          ? "search order, the reranker failed"
          : "search order";
      this.toolResult(
        callId,
        `${options.map((o, i) => `${i + 1}. ${o.customer}`).join(", ")} (${order})`,
        sub,
      );
      this.setEmail(domain, { stage: "drafting", options, reranked: retrieval.reranked });
    } else if (progress.stage === "drafted") {
      const options = this.view.leads[domain]?.email?.options ?? [];
      const cited = options.find((o) => o.slug === progress.email.caseStudy);
      this.setEmail(domain, {
        stage: "reviewing",
        drafts: progress.draft,
        subject: progress.email.subject,
        body: progress.email.body,
        caseStudy: cited,
      });
    } else {
      const reviews = this.view.leads[domain]?.email?.reviews ?? [];
      this.setEmail(domain, {
        stage: progress.round.passed ? "reviewing" : "drafting",
        reviews: [...reviews, reviewView(progress.draft, progress.round)],
      });
    }
  }

  onStep(step: CampaignStep): void {
    switch (step.node) {
      case "icp_parser": {
        const labels = describeIcp(step.icp, this.options.campaign.asOf);
        this.patch([{ op: "add", path: "/icp", value: labels }]);
        this.emit({ type: EventType.STEP_FINISHED, stepName: step.node });
        this.say(`Parsed the request: ${labels.join(" · ")}.`);
        return;
      }

      case "prospector": {
        const { filters, candidates, excluded, overLimit } = step.prospect;
        const leads: Record<string, LeadView> = {};
        for (const c of candidates) leads[c.domain] = leadFromCandidate(c);
        for (const e of excluded) {
          leads[e.candidate.domain] = {
            ...leadFromCandidate(e.candidate),
            stage: "skipped",
            skippedReason: e.reason,
          };
        }
        this.patch([
          { op: "add", path: "/search", value: filters },
          { op: "add", path: "/leads", value: leads },
          { op: "add", path: "/order", value: Object.keys(leads) },
        ]);
        this.emit({ type: EventType.STEP_FINISHED, stepName: step.node });
        const found = candidates.length + excluded.length + overLimit.length;
        const parts = [`Found ${found} ${found === 1 ? "company" : "companies"}.`];
        for (const e of excluded) parts.push(`Skipping ${e.candidate.name}: ${e.reason}.`);
        if (overLimit.length > 0) parts.push(`${overLimit.length} more are over the limit.`);
        parts.push(
          candidates.length > 0
            ? `Researching ${candidates.length} in parallel: ${candidates.map((c) => c.name).join(", ")}.`
            : "Nothing left to research.",
        );
        this.say(parts.join(" "));
        return;
      }

      case "researcher": {
        const { domain, attempt, outcome } = step;
        const sub = subagentRunId("researcher", domain, attempt);
        if (outcome.status === "done") {
          const fields = researchFields(outcome.result, this.options.campaign.seller);
          this.setLead(domain, { ...fields, stage: "researched", activity: undefined });
          this.emit({
            type: EventType.SUBAGENT_FINISHED,
            subagentRunId: sub,
            outcome: { type: "success" },
            result: {
              verifiedSignals: fields.signals?.length ?? 0,
              rejectedSignals: fields.rejectedSignals ?? 0,
              injectionsBlocked: fields.injections?.length ?? 0,
            },
          });
        } else {
          this.setLead(domain, {
            stage: "research_failed",
            activity: undefined,
            error: outcome.error,
          });
          this.emit({ type: EventType.SUBAGENT_ERROR, subagentRunId: sub, message: outcome.error });
          this.say(
            attempt < MAX_RESEARCH_ATTEMPTS
              ? `Research on ${this.name(domain)} failed (${outcome.error}). Trying once more.`
              : `Research on ${this.name(domain)} failed again, so it can't be scored.`,
          );
        }
        return;
      }

      case "scorer": {
        const ops = step.leads.flatMap((lead) =>
          this.leadOps(lead.domain, {
            stage: lead.status,
            score: lead.score,
            scoreItems: lead.items.map(({ label, points, max, detail }) => ({
              label,
              points,
              max,
              detail,
            })),
            reasons: lead.reasons.length > 0 ? lead.reasons : undefined,
          }),
        );
        const scored = step.leads.map((lead) => lead.domain);
        const rest = this.view.order.filter((domain) => !scored.includes(domain));
        this.patch([...ops, { op: "add", path: "/order", value: [...scored, ...rest] }]);
        this.emit({ type: EventType.STEP_FINISHED, stepName: step.node });

        const qualified = step.leads.filter((l) => l.status === "qualified");
        const parts = [
          qualified.length > 0
            ? `${qualified.length} of ${step.leads.length} qualify: ${qualified.map((l) => `${this.name(l.domain)} (${l.score})`).join(", ")}.`
            : `None of the ${step.leads.length} leads qualify.`,
        ];
        for (const lead of step.leads.filter((l) => l.status === "disqualified")) {
          parts.push(
            `${this.name(lead.domain)} is out. ${lead.reasons[0] ?? `Scored ${lead.score}`}.`,
          );
        }
        if (qualified.length > 0 && this.options.campaign.outreach) {
          parts.push("Writing their emails next.");
        }
        this.say(parts.join(" "));
        return;
      }

      case "copywriter": {
        const { domain, outcome } = step;
        const sub = subagentRunId("copywriter", domain);
        if (outcome.status === "done") {
          const { result } = outcome;
          this.setLead(domain, { email: emailView(result) });
          this.emit({
            type: EventType.SUBAGENT_FINISHED,
            subagentRunId: sub,
            outcome: { type: "success" },
            result: {
              status: result.status,
              drafts: result.rounds.length,
              caseStudy: result.email.caseStudy,
            },
          });
          const cites = result.caseStudy ? `, cites ${result.caseStudy.customerName}` : "";
          this.say(
            result.status === "ready"
              ? `The ${this.name(domain)} email passed review on draft ${result.rounds.length}${cites}. It's waiting for your approval.`
              : `The ${this.name(domain)} email still fails review after ${result.rounds.length} drafts, so it's flagged for you to fix.`,
          );
        } else {
          this.setEmail(domain, { stage: "failed", error: outcome.error });
          this.emit({ type: EventType.SUBAGENT_ERROR, subagentRunId: sub, message: outcome.error });
          this.say(`Couldn't write the ${this.name(domain)} email: ${outcome.error}`);
        }
        return;
      }

      case "approval": {
        const ops: JsonPatchOperation[] = [];
        const count = { approved: 0, edited: 0, rejected: 0 };
        for (const [domain, lead] of Object.entries(this.view.leads)) {
          const email = lead.email;
          const pending = email?.approval;
          if (!email || !pending) continue;
          const decision = step.decisions[domain];
          let approval: ApprovalView;
          if (decision?.action === "approve") {
            const edited =
              (decision.subject !== undefined && decision.subject !== email.subject) ||
              (decision.body !== undefined && decision.body !== email.body);
            count.approved++;
            if (edited) count.edited++;
            approval = { status: "sending", to: pending.to, edited };
          } else if (decision?.action === "reject") {
            count.rejected++;
            approval = {
              status: "rejected",
              to: pending.to,
              ...(decision.reason && { reason: decision.reason }),
            };
          } else {
            approval = { status: "skipped", to: pending.to, reason: "No decision" };
          }
          ops.push(...this.approvalOps(domain, approval));
        }
        this.patch(ops);
        const edits = count.edited > 0 ? ` (${count.edited} edited)` : "";
        this.say(`Got your review: ${count.approved} to send${edits}, ${count.rejected} rejected.`);
        return;
      }

      case "sender": {
        const ops = Object.entries(step.delivery).flatMap(([domain, outcome]) => {
          const to = this.view.leads[domain]?.email?.approval?.to ?? null;
          if (outcome.status === "sent") {
            return this.approvalOps(domain, {
              status: "sent",
              to: outcome.to,
              edited: outcome.edited,
              messageId: outcome.messageId,
              sentAt: outcome.sentAt,
              ...(outcome.edited && { subject: outcome.subject, body: outcome.body }),
            });
          }
          if (outcome.status === "failed") {
            return this.approvalOps(domain, {
              status: "failed",
              to,
              edited: outcome.edited,
              error: outcome.error,
            });
          }
          return []; // Rejected and skipped emails were shown when the review came in.
        });
        this.patch(ops);
        this.emit({ type: EventType.STEP_FINISHED, stepName: step.node });
        const sent = Object.entries(step.delivery).flatMap(([domain, o]) =>
          o.status === "sent" ? [`${this.name(domain)} (${o.to.name})`] : [],
        );
        const failed = Object.entries(step.delivery).flatMap(([domain, o]) =>
          o.status === "failed" ? [`${this.name(domain)}: ${o.error}`] : [],
        );
        const parts = [
          sent.length > 0
            ? `Sent ${sent.length} ${sent.length === 1 ? "email" : "emails"} to the test inbox: ${sent.join(", ")}.`
            : "Nothing was sent.",
        ];
        if (failed.length > 0) parts.push(`Couldn't send ${failed.join("; ")}.`);
        this.say(parts.join(" "));
        return;
      }

      case "learner": {
        const memory = {
          using: this.view.memory?.using ?? [],
          learned: step.learned,
          ...(step.error && { error: step.error }),
        };
        this.patch([{ op: "add", path: "/memory", value: memory }]);
        this.emit({ type: EventType.STEP_FINISHED, stepName: step.node });
        const lessons = step.learned.map((l) => `"${l.content}"`).join(" ");
        this.say(
          step.learned.length > 0
            ? `Learned from your review: ${lessons} Future emails will follow ${step.learned.length === 1 ? "it" : "them"}.`
            : step.error
              ? `Couldn't learn from this review: ${step.error}`
              : "Nothing new to learn from this review.",
        );
        return;
      }
    }
  }

  async finish(result: CampaignResult): Promise<void> {
    let campaignId: string | undefined;
    try {
      campaignId = await this.options.save?.(result);
    } catch (error) {
      this.say(`The run finished but couldn't be saved: ${errorMessage(error)}`);
    }
    const traceUrl =
      result.traceId && this.options.traceUrl
        ? await this.options.traceUrl(result.traceId).catch(() => undefined)
        : undefined;

    const emails = Object.values(result.outreach).flatMap((o) =>
      o.status === "done" ? [o.result] : [],
    );
    const qualified = result.leads.filter((l) => l.status === "qualified");
    const delivered = Object.values(result.delivery ?? {});
    const summary = {
      qualified: qualified.length,
      emailsReady: emails.filter((e) => e.status === "ready").length,
      emailsFlagged: emails.filter((e) => e.status === "flagged").length,
      ...(result.delivery && {
        emailsSent: delivered.filter((d) => d.status === "sent").length,
        emailsRejected: delivered.filter((d) => d.status === "rejected").length,
      }),
      inputTokens: result.usage.inputTokens,
      outputTokens: result.usage.outputTokens,
      seconds: Math.round(result.latencyMs / 1000),
      ...(campaignId && { campaignId }),
      ...(traceUrl && { traceUrl }),
    };
    const paused = result.status === "awaiting_approval" ? result.approval : undefined;
    if (paused) this.markPending(paused);
    this.patch([
      { op: "add", path: "/summary", value: summary },
      { op: "add", path: "/status", value: paused ? "awaiting_approval" : "done" },
    ]);

    const leads = `${summary.qualified} qualified ${summary.qualified === 1 ? "lead" : "leads"}`;
    if (paused) {
      const n = paused.drafts.length;
      this.say(
        `Done in ${duration(result.latencyMs)}: ${leads}. ${n} ${n === 1 ? "email is" : "emails are"} ready for your review: approve, edit or reject each one. Nothing is sent until you do.`,
      );
    } else if (result.resumed) {
      this.say(
        `Review done: ${summary.emailsSent ?? 0} sent, ${summary.emailsRejected ?? 0} rejected.`,
      );
    } else {
      const ready = result.writeEmails
        ? `, ${summary.emailsReady} ${summary.emailsReady === 1 ? "email" : "emails"} waiting for your approval` +
          (summary.emailsFlagged > 0 ? `, ${summary.emailsFlagged} flagged for you to fix` : "")
        : "";
      this.say(`Done in ${duration(result.latencyMs)}: ${leads}${ready}.`);
    }

    const { threadId, runId } = this.options;
    this.emit({
      type: EventType.RUN_FINISHED,
      threadId,
      runId,
      outcome: paused
        ? {
            type: "interrupt",
            interrupts: approvalInterrupts(paused),
          }
        : { type: "success" },
      result: {
        ...(campaignId && { campaignId }),
        leads: result.leads.map((l) => ({ domain: l.domain, status: l.status, score: l.score })),
        emails: Object.fromEntries(
          Object.entries(result.outreach).map(([domain, o]) => [
            domain,
            result.delivery?.[domain]?.status ?? (o.status === "done" ? o.result.status : "failed"),
          ]),
        ),
      },
      usage: [
        {
          provider: this.options.campaign.provider.id,
          inputTokens: result.usage.inputTokens,
          outputTokens: result.usage.outputTokens,
          totalTokens: result.usage.inputTokens + result.usage.outputTokens,
        },
      ],
    });
  }

  /**
   * Shows a saved run that's waiting for review again (the rep reloaded the page, or came back
   * the next day) and asks the same questions. Nothing runs and nothing is saved twice.
   */
  reopen(saved: CampaignResult): void {
    const request = saved.approval!;
    const n = request.drafts.length;
    this.patch([{ op: "add", path: "/status", value: "awaiting_approval" }]);
    this.say(
      `This campaign is waiting for your review: ${n} ${n === 1 ? "email" : "emails"} to approve, edit or reject.`,
    );
    const { threadId, runId } = this.options;
    this.emit({
      type: EventType.RUN_FINISHED,
      threadId,
      runId,
      outcome: { type: "interrupt", interrupts: approvalInterrupts(request) },
    });
  }

  /** `cancelled`: the run was stopped on purpose, which isn't an error. */
  fail(error: unknown, cancelled = false): void {
    if (cancelled) {
      this.patch([{ op: "add", path: "/status", value: "failed" }]);
      const { threadId, runId } = this.options;
      this.emit({ type: EventType.RUN_FINISHED, threadId, runId, outcome: { type: "cancelled" } });
      return;
    }
    const message = errorMessage(error);
    this.patch([
      { op: "add", path: "/status", value: "failed" },
      { op: "add", path: "/error", value: message },
    ]);
    this.emit({
      type: EventType.RUN_ERROR,
      message,
      code: isLLMError(error) ? error.kind : "internal",
    });
  }
}

// --- the stream ----------------------------------------------------------------------------

/** Everything already queued, then the end. */
async function* channelOf<T>(channel: Channel<T>): AsyncGenerator<T> {
  channel.close();
  yield* channel;
}

/** A push-to-pull queue: the run pushes events as callbacks fire, the stream pulls them. */
class Channel<T> {
  private items: T[] = [];
  private waiting?: (result: IteratorResult<T, undefined>) => void;
  private closed = false;

  push(item: T): void {
    if (this.closed) return;
    if (this.waiting) {
      const wake = this.waiting;
      this.waiting = undefined;
      wake({ value: item, done: false });
    } else {
      this.items.push(item);
    }
  }

  close(): void {
    this.closed = true;
    this.waiting?.({ value: undefined, done: true });
    this.waiting = undefined;
  }

  async *[Symbol.asyncIterator](): AsyncGenerator<T> {
    for (;;) {
      if (this.items.length > 0) {
        yield this.items.shift()!;
      } else if (this.closed) {
        return;
      } else {
        const next = await new Promise<IteratorResult<T, undefined>>((resolve) => {
          this.waiting = resolve;
        });
        if (next.done) return;
        yield next.value;
      }
    }
  }
}

/**
 * The rep's answers to a paused run's interrupts, as decisions by domain. A cancelled entry is
 * no decision (that email isn't sent); payloads are checked again when the run resumes.
 */
export function decisionsFromResume(entries: readonly ResumeEntry[]): ApprovalResponse {
  const decisions: ApprovalResponse = {};
  for (const entry of entries) {
    const domain = domainOfInterrupt(entry.interruptId);
    if (domain && entry.status === "resolved" && entry.payload) decisions[domain] = entry.payload;
  }
  return decisions;
}

/**
 * Runs a campaign, or resumes one paused for review, and yields its AG-UI events as they
 * happen. Stopping early (the consumer returns, or `signal` aborts) stops the run, so a closed
 * browser tab doesn't keep spending model quota.
 */
export async function* streamCampaign(options: CampaignStreamOptions): AsyncGenerator<AguiEvent> {
  const channel = new Channel<AguiEvent>();
  const events = new CampaignEvents(options, (event) => channel.push(event));
  const stop = new AbortController();
  const onAbort = () => stop.abort(options.signal?.reason);
  options.signal?.addEventListener("abort", onAbort, { once: true });
  const campaign = { ...options.campaign, threadId: options.threadId, signal: stop.signal };

  if (options.resume || options.reopen) {
    // A resumed (or reopened) run starts from the board as it was saved.
    let saved: CampaignResult | undefined;
    try {
      saved = await loadCampaign(options.threadId, campaign);
    } catch (error) {
      events.start();
      events.fail(error);
      options.signal?.removeEventListener("abort", onAbort);
      yield* channelOf(channel);
      return;
    }
    if (saved?.status !== "awaiting_approval") {
      events.start();
      events.fail(new Error("This campaign isn't waiting for a review."));
      options.signal?.removeEventListener("abort", onAbort);
      yield* channelOf(channel);
      return;
    }
    events.restore(saved);
    if (options.reopen) {
      events.start();
      events.reopen(saved);
      options.signal?.removeEventListener("abort", onAbort);
      yield* channelOf(channel);
      return;
    }
  }

  events.start();
  void (async () => {
    try {
      const result = options.resume
        ? await resumeCampaign(options.threadId, options.resume, campaign, events)
        : await runCampaign(options.request ?? "", campaign, events);
      await events.finish(result);
    } catch (error) {
      events.fail(error, stop.signal.aborted);
    } finally {
      channel.close();
    }
  })();

  try {
    yield* channel;
  } finally {
    stop.abort();
    options.signal?.removeEventListener("abort", onAbort);
  }
}
