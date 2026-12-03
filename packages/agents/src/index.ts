/**
 * SignalPulse's agents and LLM tasks: turning a rep's request into an ICP, and the research
 * agent that investigates one company over MCP and returns only grounded claims.
 */
export { icpSchema, type Icp } from "./icp/schema";
export { ICP_SYSTEM_PROMPT, MAX_REQUEST_LENGTH, parseIcp } from "./icp/parse-icp";
export { fundedSince, monthsBefore } from "./icp/dates";
export { EXPECTED_DEMO_ICP, compareIcp, type FieldCheck } from "./icp/demo-expectation";

export {
  createResearchGraph,
  researchCompany,
  type ResearchOptions,
  type ResearchResult,
  type ToolLogEntry,
} from "./research/agent";
export {
  connectResearchTools,
  type ConnectOptions,
  type ResearchTools,
  type ToolOutcome,
} from "./research/mcp-tools";
export {
  checkGrounding,
  quoteAppears,
  type CheckedSignal,
  type GroundingVerdict,
  type PageRecord,
  type TechRecord,
} from "./research/grounding";
export {
  fenceUntrusted,
  scanUntrusted,
  type FindingLayer,
  type InjectionFinding,
} from "./research/sanitize";
export {
  researchReport,
  SIGNAL_TYPES,
  SOC2_STATUSES,
  type ReportedSignal,
  type ResearchReport,
} from "./research/report";
export { saveResearch, sourceKind, type SaveSummary } from "./research/persist";
export {
  gradeAgainstAnswerKey,
  type AnswerKeyGrade,
  type SignalMatch,
} from "./research/answer-key";
export { type Seller } from "./research/prompt";
export { initTracing, langfuseConfigured, type Tracing } from "./tracing";
