/**
 * What the research agent hands in through its submit_report tool. Every signal carries a quote
 * and the URL it came from, and so does every qualification answer, so the grounding check
 * (grounding.ts) can verify them mechanically.
 *
 * The qualification part depends on the seller (see seller.ts), so the schema is built per
 * seller: Acme Trust's report asks about SOC 2 and ISO 27001, another seller's about other things.
 */
import { signalTypeEnum } from "@signalpulse/db";
import { z } from "zod";

import { answersFor, type SellerProfile } from "../seller";

export const SIGNAL_TYPES = signalTypeEnum.enumValues;
export type SignalType = (typeof SIGNAL_TYPES)[number];

export const reportedSignal = z.object({
  type: z.enum(SIGNAL_TYPES),
  summary: z
    .string()
    .min(5)
    .max(300)
    .describe('One plain sentence, e.g. "$14M Series A led by Northpeak Ventures, 19 Aug 2026".'),
  evidence: z
    .string()
    .min(3)
    .max(600)
    .describe(
      "Copied word for word from the page text (not your own words): the sentence that proves " +
        "the claim. For tech_stack, copy the evidence string detect_tech_stack returned.",
    ),
  sourceUrl: z
    .string()
    .min(1)
    .describe("The URL of the page the evidence comes from, exactly as the tool returned it."),
  observedOn: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .describe("YYYY-MM-DD when the event happened, if the page gives a date."),
  confidence: z.number().min(0).max(1).describe("How sure you are, 0 to 1."),
});
export type ReportedSignal = z.infer<typeof reportedSignal>;

export interface QualificationAnswer {
  answer: string;
  evidence?: string;
  sourceUrl?: string;
}

export interface ResearchReport {
  companyName: string;
  summary: string;
  sellsToEnterprise: "yes" | "no" | "unknown";
  customerRegions: string[];
  /** Keyed by criterion id, e.g. { soc2: { answer: "planned", evidence, sourceUrl } }. */
  qualification: Record<string, QualificationAnswer>;
  signals: ReportedSignal[];
}

/** The submit_report schema for one seller. */
export function reportSchemaFor(seller: SellerProfile): z.ZodType<ResearchReport> {
  const qualification = z.object(
    Object.fromEntries(
      seller.qualification.map((criterion) => [
        criterion.id,
        z.object({
          answer: z
            .enum(answersFor(criterion))
            .describe(
              criterion.question +
                (criterion.evidenceFrom === "trust"
                  ? " Only the company's own security or trust page counts."
                  : "") +
                " Use unknown if no page you read says.",
            ),
          evidence: z
            .string()
            .max(600)
            .optional()
            .describe("Quote, word for word, from the page that answers it. Omit when unknown."),
          sourceUrl: z.string().optional().describe("URL of that page. Omit when unknown."),
        }),
      ]),
    ),
  );

  return z.object({
    companyName: z.string().min(1).max(120),
    summary: z
      .string()
      .min(10)
      .max(800)
      .describe(
        `Two or three sentences: what the company does and why it needs ${seller.name} now (or not).`,
      ),
    sellsToEnterprise: z
      .enum(["yes", "no", "unknown"])
      .describe("yes if it has an enterprise plan or names large customers."),
    customerRegions: z
      .array(z.string())
      .max(10)
      .describe('Where its named customers are, e.g. ["India", "US", "EU"].'),
    qualification,
    signals: z.array(reportedSignal).max(20),
  }) as unknown as z.ZodType<ResearchReport>;
}
