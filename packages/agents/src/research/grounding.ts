/**
 * The grounding check: a claim survives only if the page it cites was actually read during the
 * run and actually says it. Runs in code, not in a model, so a confident hallucination (or a
 * claim an injected page talked the model into) can't talk its way past it.
 */
import { UNKNOWN, type SellerProfile } from "../seller";
import type { QualificationAnswer, ReportedSignal } from "./report";

/** A page the agent read with fetch_page, as the model saw it (after sanitizing). */
export interface PageRecord {
  url: string;
  title?: string;
  publishedOn?: string;
  text: string;
}

/** What detect_tech_stack found on one URL. */
export interface TechRecord {
  url: string;
  technologies: { name: string; category: string; evidence: string }[];
}

export type GroundingVerdict =
  { status: "verified"; exactQuote: boolean } | { status: "rejected"; reason: string };

export interface CheckedSignal {
  signal: ReportedSignal;
  /** Canonical URL of the cited page. */
  sourceUrl: string;
  verdict: GroundingVerdict;
}

/** Collapses the differences that don't change meaning: case, spacing, quotes, dashes, markup. */
export function normalizeForMatch(text: string): string {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\u2018\u2019\u201a\u201b]/g, "'")
    .replace(/[\u201c\u201d\u201e\u201f]/g, '"')
    .replace(/[\u2010-\u2015\u2212]/g, "-")
    .replace(/^#+\s*|^-\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim();
}

function words(text: string): string[] {
  return normalizeForMatch(text).match(/[a-z0-9$%]+/g) ?? [];
}

/**
 * Exact (normalized) substring, or a near-quote: at least 85% of the quote's words appear on the
 * page and every number in it does. Models often trim or slightly reword a quote; numbers are
 * where a reworded quote turns into a wrong fact, so they must match exactly.
 */
export function quoteAppears(
  quote: string,
  pageText: string,
): { found: false } | { found: true; exact: boolean } {
  const page = normalizeForMatch(pageText);
  const needle = normalizeForMatch(quote).replace(/^["']|["']$/g, "");
  if (needle.length > 0 && page.includes(needle)) return { found: true, exact: true };

  const pageWords = new Set(words(pageText));
  const quoteWords = words(quote).filter((word) => word.length > 2 || /\d/.test(word));
  if (quoteWords.length < 4) return { found: false };
  const numbers = quoteWords.filter((word) => /\d/.test(word));
  if (!numbers.every((number) => pageWords.has(number))) return { found: false };
  const covered = quoteWords.filter((word) => pageWords.has(word)).length / quoteWords.length;
  return covered >= 0.85 ? { found: true, exact: false } : { found: false };
}

/** Compliance status only counts from the company's own security or trust page. */
export function isTrustPage(url: string): boolean {
  return /\/(security|trust|trust-center|compliance)(\/|$)/i.test(url);
}

export interface GroundingInput {
  signals: ReportedSignal[];
  pages: Record<string, PageRecord>;
  tech: Record<string, TechRecord>;
  /** Maps a cited URL to the canonical form the tools returned (sandbox paths, no trailing /). */
  canonicalUrl: (url: string) => string;
}

export function checkGrounding(input: GroundingInput): CheckedSignal[] {
  return input.signals.map((signal): CheckedSignal => {
    const sourceUrl = input.canonicalUrl(signal.sourceUrl);
    const reject = (reason: string): CheckedSignal => ({
      signal,
      sourceUrl,
      verdict: { status: "rejected", reason },
    });

    if (signal.type === "tech_stack") {
      const tech = input.tech[sourceUrl];
      if (!tech) return reject("detect_tech_stack was never run on the cited URL");
      const claim = normalizeForMatch(`${signal.summary} ${signal.evidence}`);
      const match = tech.technologies.some(
        (t) =>
          claim.includes(normalizeForMatch(t.name)) ||
          normalizeForMatch(t.evidence).includes(normalizeForMatch(signal.evidence)),
      );
      return match
        ? { signal, sourceUrl, verdict: { status: "verified", exactQuote: true } }
        : reject("no technology detected on the cited URL matches the claim");
    }

    const page = input.pages[sourceUrl];
    if (!page) return reject("the cited page was never read during this run");
    if (signal.type === "compliance" && !isTrustPage(sourceUrl)) {
      return reject("compliance status must come from the company's security or trust page");
    }
    const quote = quoteAppears(signal.evidence, [page.title ?? "", page.text].join("\n"));
    return quote.found
      ? { signal, sourceUrl, verdict: { status: "verified", exactQuote: quote.exact } }
      : reject("the evidence quote doesn't appear on the cited page");
  });
}

export interface QualificationCheck {
  id: string;
  question: string;
  /** What the model said. */
  claimed: string;
  /** What stands after the check: the claim if verified, otherwise "unknown". */
  answer: string;
  verified: boolean;
  evidence?: string;
  sourceUrl?: string;
  /** Why a claimed answer was downgraded to unknown. */
  reason?: string;
}

/**
 * Qualification answers decide whether a lead is ruled out, so they get the same treatment as
 * signals: a claimed answer stands only if its quote is on a page read during the run (the
 * company's trust page, when the criterion says so) and the quote is about the question (it
 * names the topic). Anything else becomes "unknown".
 */
export function checkQualification(input: {
  seller: SellerProfile;
  answers: Record<string, QualificationAnswer>;
  pages: Record<string, PageRecord>;
  canonicalUrl: (url: string) => string;
}): QualificationCheck[] {
  return input.seller.qualification.map((criterion): QualificationCheck => {
    const given = input.answers[criterion.id];
    const claimed = given?.answer ?? UNKNOWN;
    const base = { id: criterion.id, question: criterion.question, claimed };
    if (claimed === UNKNOWN) return { ...base, answer: UNKNOWN, verified: true };

    const downgrade = (reason: string): QualificationCheck => ({
      ...base,
      answer: UNKNOWN,
      verified: false,
      reason,
    });
    if (!given?.evidence || !given.sourceUrl) return downgrade("no quote or source was given");
    const sourceUrl = input.canonicalUrl(given.sourceUrl);
    const page = input.pages[sourceUrl];
    if (!page) return downgrade("the cited page was never read during this run");
    if (criterion.evidenceFrom === "trust" && !isTrustPage(sourceUrl)) {
      return downgrade("this must come from the company's security or trust page");
    }
    if (!quoteAppears(given.evidence, [page.title ?? "", page.text].join("\n")).found) {
      return downgrade("the quote doesn't appear on the cited page");
    }
    const quote = normalizeForMatch(given.evidence);
    if (!criterion.mentions.some((term) => quote.includes(normalizeForMatch(term)))) {
      return downgrade(`the quote doesn't mention ${criterion.mentions[0]!.toUpperCase()}`);
    }
    return { ...base, answer: claimed, verified: true, evidence: given.evidence, sourceUrl };
  });
}
