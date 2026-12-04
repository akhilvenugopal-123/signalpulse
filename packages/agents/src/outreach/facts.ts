/**
 * What an email may say about the prospect: the research's verified signals and verified
 * qualification answers, numbered F1, F2... Rejected claims never get here, so the copywriter
 * can't build an email on something the grounding check threw out.
 */
import type { ResearchResult } from "../research/agent";
import { UNKNOWN } from "../seller";

export interface Fact {
  id: string;
  /** Signal type, or "qualification". */
  type: string;
  summary: string;
  /** The quote from the company's page. */
  evidence: string;
  sourceUrl: string;
  observedOn?: string;
}

export function leadFacts(research: ResearchResult): Fact[] {
  const facts: Omit<Fact, "id">[] = research.checkedSignals
    .filter((c) => c.verdict.status === "verified")
    .map((c) => ({
      type: c.signal.type,
      summary: c.signal.summary,
      evidence: c.signal.evidence,
      sourceUrl: c.sourceUrl,
      ...(c.signal.observedOn && { observedOn: c.signal.observedOn }),
    }));
  for (const q of research.qualification) {
    if (q.verified && q.answer !== UNKNOWN && q.evidence && q.sourceUrl) {
      facts.push({
        type: "qualification",
        summary: `${q.question} ${q.answer.replace(/_/g, " ")}`,
        evidence: q.evidence,
        sourceUrl: q.sourceUrl,
      });
    }
  }
  return facts.map((fact, i) => ({ id: `F${i + 1}`, ...fact }));
}
