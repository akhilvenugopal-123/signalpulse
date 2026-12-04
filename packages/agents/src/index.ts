/**
 * SignalPulse's agents: the ICP parser, the research agent, case study retrieval (RAG), the
 * copywriter with its critic, and the campaign supervisor that runs them (prospecting, parallel
 * research, scoring, outreach), plus the evals that grade them.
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
  type OutreachStyle,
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
  type OutreachOutcome,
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
export {
  RETRIEVAL_SETUPS,
  RETRIEVAL_TARGETS,
  retrievalFailures,
  scoreRetrieval,
  type QueryOutcome,
  type RetrievalScores,
  type RetrievalSetup,
} from "./eval/grade-retrieval";
export { normalizeRegions, regionCode } from "./regions";

export { chunkCaseStudy, type CaseStudyChunk } from "./rag/chunk";
export {
  createMemoryStore,
  keywordTerms,
  type CaseStudyDocument,
  type ChunkHit,
  type SearchStore,
} from "./rag/store";
export { createPgStore, indexCaseStudies, type IndexSummary } from "./rag/pg-store";
export {
  fuseByCaseStudy,
  reciprocalRankFusion,
  RRF_K,
  type FusedCaseStudy,
  type FusedChunk,
  type SearchMethod,
} from "./rag/fusion";
export { rerankCaseStudies, type RerankScore } from "./rag/rerank";
export {
  createCaseStudyRetriever,
  type CaseStudyRetriever,
  type RetrievalMode,
  type RetrievalResult,
  type RetrieveOptions,
  type RetrievedCaseStudy,
} from "./rag/retriever";
export { caseStudyQuery } from "./rag/query";

export { leadFacts, type Fact } from "./outreach/facts";
export {
  checkEmail,
  numbersIn,
  wordCount,
  type CheckContext,
  type EmailDraft,
  type RuleId,
  type RuleIssue,
} from "./outreach/checks";
export {
  critiqueEmail,
  draftEmail,
  PASS_SCORE,
  type Critique,
  type CritiqueScores,
  type WritingContext,
} from "./outreach/copywriter";
export {
  createOutreachGraph,
  MAX_DRAFTS,
  writeOutreach,
  type OutreachOptions,
  type OutreachResult,
  type ReviewRound,
} from "./outreach/writer";
