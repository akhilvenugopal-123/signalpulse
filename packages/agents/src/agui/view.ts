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
  status: "running" | "done" | "failed";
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

export function initialView(request: string, seller: string, qualifyAt: number): CampaignView {
  return { request, seller, qualifyAt, status: "running", leads: {}, order: [] };
}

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
    default:
      return name.replaceAll("_", " ");
  }
}
