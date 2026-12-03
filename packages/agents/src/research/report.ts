/**
 * What the research agent hands in through its submit_report tool. Every signal carries a quote
 * and the URL it came from, so the grounding check (grounding.ts) can verify it mechanically.
 */
import { signalTypeEnum } from "@signalpulse/db";
import { z } from "zod";

export const SIGNAL_TYPES = signalTypeEnum.enumValues;
export type SignalType = (typeof SIGNAL_TYPES)[number];

export const SOC2_STATUSES = ["none", "planned", "in_progress", "certified", "unknown"] as const;
export type Soc2Status = (typeof SOC2_STATUSES)[number];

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

export const researchReport = z.object({
  companyName: z.string().min(1).max(120),
  summary: z
    .string()
    .min(10)
    .max(800)
    .describe("Two or three sentences: what the company does and why SOC 2 matters to it now."),
  soc2Status: z
    .enum(SOC2_STATUSES)
    .describe("From the company's own security or trust page only. unknown if you found none."),
  iso27001: z.enum(["yes", "no", "unknown"]).describe("ISO 27001 certified, from the trust page."),
  sellsToEnterprise: z
    .enum(["yes", "no", "unknown"])
    .describe("yes if it has an enterprise plan or names large customers."),
  customerRegions: z
    .array(z.string())
    .max(10)
    .describe('Where its named customers are, e.g. ["India", "US", "EU"].'),
  signals: z.array(reportedSignal).max(20),
});
export type ResearchReport = z.infer<typeof researchReport>;
