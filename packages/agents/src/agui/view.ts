/**
 * The campaign as the UI shows it: the shared state of an AG-UI run. The server sends it once
 * (STATE_SNAPSHOT), then only what changed (STATE_DELTA, as JSON Patch). Plain JSON with no
 * server imports, so the browser uses these types and helpers too.
 */

export type LeadStage =
  | "queued"
  | "researching"
  | "researched"
  | "research_failed"
  | "skipped"
  | "qualified"
  | "disqualified";

export interface SignalView {
  type: string;
  summary: string;
  /** The quote from the page, word for word. */
  evidence: string;
  /** The page it came from: a sandbox path the app serves, so the link opens it. */
  url: string;
  observedOn?: string;
}

export interface QualificationView {
  id: string;
  /** A short name for the question, e.g. "SOC 2". */
  label: string;
  question: string;
  /** What stands after the grounding check ("unknown" when the claim didn't hold up). */
  answer: string;
  /** What the model said. */
  claimed: string;
  verified: boolean;
  /** This answer rules the company out, by the seller's rules. */
  rulesOut: boolean;
  evidence?: string;
  url?: string;
  /** Why a claim was downgraded. */
  reason?: string;
}

export interface ScoreItemView {
  label: string;
  points: number;
  max: number;
  detail: string;
}

export interface InjectionView {
  rule: string;
  url?: string;
}

export interface CaseStudyView {
  slug: string;
  customer: string;
  title: string;
  /** The reranker's reason for this pick. */
  reason?: string;
}

export interface ReviewView {
  draft: number;
  passed: boolean;
  /** Rule checks the draft broke, as "rule: message". */
  rules: string[];
  /** The critic's 1 to 5 scores (absent when the rules already failed the draft). */
  scores?: Record<string, number>;
  feedback?: string[];
}

export type EmailStage = "searching" | "drafting" | "reviewing" | "ready" | "flagged" | "failed";

export interface ContactView {
  name: string;
  email: string;
  title?: string;
}

/** The rep's review of one email, and what happened after it. */
export interface ApprovalView {
  status: "pending" | "sending" | "sent" | "rejected" | "skipped" | "failed";
  /** Who it goes to; null when there's no contact, so it can't be sent. */
  to: ContactView | null;
  /** The AG-UI interrupt that asks about it, while pending. */
  interruptId?: string;
  /** The rep changed it before approving. */
  edited?: boolean;
  /** What was sent, when the rep edited it. */
  subject?: string;
  body?: string;
  reason?: string;
  error?: string;
  messageId?: string;
  sentAt?: string;
}

export interface EmailView {
  stage: EmailStage;
  /** Drafts written so far. */
  drafts: number;
  subject?: string;
  body?: string;
  caseStudy?: CaseStudyView;
  /** What retrieval offered the copywriter, best first. */
  options?: CaseStudyView[];
  reranked?: boolean;
  reviews: ReviewView[];
  /** The facts the email cites. */
  cites?: string[];
  error?: string;
  /** Present once the run asks the rep to review it. */
  approval?: ApprovalView;
}

export interface LeadView {
  domain: string;
  name: string;
  hq: string;
  /** e.g. "Series A · $14M · 2026-08-19". */
  funding: string;
  stage: LeadStage;
  /** What its researcher is doing right now. */
  activity?: string;
  attempt?: number;
  toolCalls: number;
  skippedReason?: string;
  summary?: string;
  signals?: SignalView[];
  /** Signals the model reported that failed the grounding check. */
  rejectedSignals?: number;
  qualification?: QualificationView[];
  injections?: InjectionView[];
  pagesRead?: number;
  score?: number;
  scoreItems?: ScoreItemView[];
  /** Why it was disqualified. */
  reasons?: string[];
  email?: EmailView;
  error?: string;
}

export interface RunSummary {
  qualified: number;
  emailsReady: number;
  emailsFlagged: number;
  /** After the review. */
  emailsSent?: number;
  emailsRejected?: number;
  inputTokens: number;
  outputTokens: number;
  seconds: number;
  /** Where the run was saved, when it was. */
  campaignId?: string;
  traceUrl?: string;
}

export interface CampaignView {
  request: string;
  seller: string;
  /** The score a lead needs to qualify. */
  qualifyAt: number;
  /** "awaiting_approval": paused until the rep reviews the emails. */
  status: "running" | "awaiting_approval" | "done" | "failed";
  /** Long-term memory: the rep's preferences this run used, and what the review taught. */
  memory?: { using: MemoryItem[]; learned?: MemoryItem[]; error?: string };
  /** The test inbox's web UI, where sent emails can be opened. */
  mailbox?: string;
  /** The parsed ICP as short labels. */
  icp?: string[];
  /** The search_companies filters the prospector used. */
  search?: Record<string, unknown>;
  leads: Record<string, LeadView>;
  /** Domains in display order: qualified first once scored. */
  order: string[];
  summary?: RunSummary;
  error?: string;
}

export interface MemoryItem {
  id: string;
  content: string;
}

export function initialView(request: string, seller: string, qualifyAt: number): CampaignView {
  return { request, seller, qualifyAt, status: "running", leads: {}, order: [] };
}

/** The rep's answer to one approval interrupt (the resume entry's payload). */
export type ApprovalAnswer =
  { action: "approve"; subject?: string; body?: string } | { action: "reject"; reason?: string };

/** The AG-UI interrupt that asks the rep about one lead's email. */
export function approvalInterruptId(domain: string): string {
  return `approve:${domain}`;
}

export function domainOfInterrupt(interruptId: string): string | undefined {
  return interruptId.startsWith("approve:") ? interruptId.slice("approve:".length) : undefined;
}

/** What answering an approval interrupt looks like (its AG-UI responseSchema). */
export const APPROVAL_RESPONSE_SCHEMA = {
  type: "object",
  oneOf: [
    {
      properties: {
        action: { const: "approve" },
        subject: { type: "string", maxLength: 200, description: "The rep's edited subject" },
        body: { type: "string", maxLength: 4000, description: "The rep's edited body" },
      },
      required: ["action"],
    },
    {
      properties: {
        action: { const: "reject" },
        reason: { type: "string", maxLength: 500, description: "Why, so it can be learned" },
      },
      required: ["action"],
    },
  ],
} as const;

/** The subagent run id for one research attempt or one copywriter. */
export function subagentRunId(
  node: "researcher" | "copywriter",
  domain: string,
  attempt = 1,
): string {
  return node === "researcher" ? `researcher:${domain}:${attempt}` : `copywriter:${domain}`;
}

/** A short, present-tense line for a tool call, e.g. "Reading supportbay.example/pricing". */
export function describeToolCall(name: string, args: Record<string, unknown>): string {
  const text = (key: string) => (typeof args[key] === "string" ? (args[key] as string) : "");
  switch (name) {
    case "fetch_page":
      return `Reading ${text("url").replace(/^https?:\/\//, "") || "a page"}`;
    case "search_news":
      return text("query") ? `Searching news for "${text("query")}"` : "Searching news";
    case "find_hiring_signals":
      return "Checking open roles";
    case "detect_tech_stack":
      return "Detecting the tech stack";
    case "search_companies":
      return "Searching companies";
    case "search_case_studies":
      return "Searching the seller's case studies";
    case "send_email":
      return `Sending to ${text("to") || "the contact"}`;
    default:
      return name.replaceAll("_", " ");
  }
}
