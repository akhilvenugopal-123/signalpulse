/**
 * SignalPulse's agents: the ICP parser, the research agent, and the campaign supervisor that
 * runs them (prospecting, parallel research, scoring), plus the eval that grades it.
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
  checkQualification,
  quoteAppears,
  type CheckedSignal,
  type GroundingVerdict,
  type PageRecord,
  type QualificationCheck,
  type TechRecord,
} from "./research/grounding";
export {
  fenceUntrusted,
  scanUntrusted,
  type FindingLayer,
  type InjectionFinding,
} from "./research/sanitize";
export {
  reportSchemaFor,
  SIGNAL_TYPES,
  type QualificationAnswer,
  type ReportedSignal,
  type ResearchReport,
} from "./research/report";
export { saveResearch, sourceKind, type SaveSummary } from "./research/persist";
export {
  gradeAgainstAnswerKey,
  type AnswerKeyGrade,
  type SignalMatch,
} from "./research/answer-key";
export {
  ACME_TRUST,
  answersFor,
  UNKNOWN,
  type QualificationCriterion,
  type SellerProfile,
} from "./seller";
export { initTracing, langfuseConfigured, type Tracing } from "./tracing";

export {
  createCampaignGraph,
  runCampaign,
  type CampaignOptions,
  type CampaignResult,
  type CampaignStep,
  type ResearchOutcome,
} from "./campaign/pipeline";
export {
  prospect,
  searchFiltersFor,
  type Candidate,
  type ExcludedCompany,
  type ProspectResult,
} from "./campaign/prospect";
export { crmExclusionReason, sandboxCrm, type Crm, type CrmRecord } from "./campaign/crm";
export { QUALIFY_AT, scoreLead, type LeadAssessment, type ScoreItem } from "./campaign/score";
export { saveCampaign, type SavedCampaign } from "./campaign/persist";
export {
  gradeCampaign,
  TARGETS,
  type CampaignGrade,
  type CompanyGrade,
} from "./eval/grade-campaign";
export { normalizeRegions, regionCode } from "./regions";
