/**
 * The search text for a lead: who the company is and the verified facts that make it a prospect.
 * Built in code from the research, not by a model, so the same lead always searches the same way.
 * Only verified signals go in: a claim the grounding check rejected shouldn't steer retrieval.
 */
import type { Candidate } from "../campaign/prospect";
import type { ResearchResult } from "../research/agent";

/** Signal types that describe the company's situation (funding and tech stack add little here). */
const DESCRIPTIVE = new Set(["product", "customer_win", "hiring", "compliance", "expansion"]);

export function caseStudyQuery(candidate: Candidate, research: ResearchResult): string {
  const report = research.report;
  const name = report?.companyName ?? candidate.name;
  const facts = research.checkedSignals
    .filter((c) => c.verdict.status === "verified" && DESCRIPTIVE.has(c.signal.type))
    .map((c) => c.signal.summary.replace(/\.?$/, "."));
  return [
    `${name}, ${candidate.industry.replace(/^B2B SaaS:\s*/i, "")} from ${candidate.hq}.`,
    report?.summary,
    report?.customerRegions.length ? `Customers in ${report.customerRegions.join(", ")}.` : "",
    ...facts,
  ]
    .filter(Boolean)
    .join(" ");
}
