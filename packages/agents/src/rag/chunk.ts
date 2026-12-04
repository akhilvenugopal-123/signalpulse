/**
 * Splits a case study into retrieval chunks. Case studies are short, so a chunk is one paragraph,
 * plus a first chunk with the title and summary.
 *
 * Every chunk starts with a contextual header (customer and industry). A paragraph on its own
 * ("It cut the time per questionnaire from 3 days to 4 hours") doesn't say whose story it is;
 * the header gives both the keyword index and the embedding that missing context.
 */
import type { SellerCaseStudy } from "@signalpulse/sandbox";

export interface CaseStudyChunk {
  ordinal: number;
  content: string;
}

export function chunkCaseStudy(study: SellerCaseStudy): CaseStudyChunk[] {
  const header = `${study.customerName} (${study.industry}, ${study.hq})`;
  return [
    `${study.title}\n${header}\n${study.summary}`,
    ...study.body.map((paragraph) => `${header}: ${paragraph}`),
  ].map((content, ordinal) => ({ ordinal, content }));
}

/** Rough token count (about 4 characters per token in English), for budgeting prompts. */
export function approxTokens(text: string): number {
  return Math.ceil(text.length / 4);
}
