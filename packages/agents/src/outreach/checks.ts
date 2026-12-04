/**
 * The critic's first pass: rules checked in code. They're cheap, exact and can't be argued with,
 * so they run before the model critic, and a draft that breaks one goes straight back to the
 * copywriter without spending a model call on review.
 *
 * The most important rule is number grounding: every number in the email must appear in the
 * facts about the prospect or in the case study it cites. A model that invents "cut audit prep
 * by 80%" fails here, the same way a hallucinated research claim fails the grounding check.
 * The check compares numbers, not number-and-unit pairs: a real number moved to the wrong claim
 * ("2 weeks" when the story says "two months") gets past it, and the critic's accuracy score
 * is what catches that.
 */
import type { RetrievedCaseStudy } from "../rag/retriever";
import type { SellerProfile } from "../seller";
import type { Fact } from "./facts";

export interface EmailDraft {
  subject: string;
  body: string;
  /** Ids of the facts (F1, F2...) the email uses. */
  factIds: string[];
  /** Slug of the case study it cites. */
  caseStudy: string;
}

export type RuleId =
  | "too_long"
  | "subject_too_long"
  | "subject_style"
  | "banned_phrase"
  | "dash"
  | "company_missing"
  | "no_question"
  | "no_fact"
  | "unknown_case_study"
  | "case_study_unnamed"
  | "ungrounded_number"
  | "link_or_email"
  | "placeholder";

export interface RuleIssue {
  rule: RuleId;
  message: string;
}

export interface CheckContext {
  seller: SellerProfile;
  companyName: string;
  facts: Fact[];
  /** The case studies the copywriter was offered. */
  caseStudies: RetrievedCaseStudy[];
}

export function wordCount(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

/** Standard names contain digits that aren't claims (SOC 2, ISO 27001, Type 2). */
const STANDARD_NAMES =
  /\b(?:soc\s*-?\s*[12]|iso(?:\/iec)?\s*-?\s*27001|pci[\s-]*dss(?:\s*v?\d(?:\.\d)?)?|type\s+(?:i{1,2}|[12]))\b/gi;

const NUMBER_WORDS: Record<string, string> = {
  one: "1",
  two: "2",
  three: "3",
  four: "4",
  five: "5",
  six: "6",
  seven: "7",
  eight: "8",
  nine: "9",
  ten: "10",
  eleven: "11",
  twelve: "12",
  fifteen: "15",
  twenty: "20",
  thirty: "30",
};
/** Number words count when they quantify something ("five weeks"), not in "one inbox". */
const COUNTED = new RegExp(
  `\\b(${Object.keys(NUMBER_WORDS).join("|")})\\s+(?=(?:working\\s+)?(?:weeks?|months?|days?|hours?|years?|quarters?)\\b)`,
  "gi",
);

/** The numbers a text states, normalized: "$14M" -> 14, "1,100" -> 1100, "five weeks" -> 5. */
export function numbersIn(text: string): string[] {
  const normalized = text
    .replace(STANDARD_NAMES, " ")
    .replace(COUNTED, (_, word: string) => `${NUMBER_WORDS[word.toLowerCase()]} `)
    .replace(/(\d),(?=\d{3}\b)/g, "$1");
  return (normalized.match(/\d+(?:\.\d+)?/g) ?? []).map((n) => String(Number(n)));
}

const LINK_OR_EMAIL = /https?:\/\/|www\.|\b[\w.+-]+@[\w-]+\.[\w.-]+\b/i;
const PLACEHOLDER = /\{\{[^}]*\}\}|\[[^\]\n]{1,40}\]/g;

export function checkEmail(draft: EmailDraft, context: CheckContext): RuleIssue[] {
  const { seller, companyName, facts, caseStudies } = context;
  const style = seller.outreach;
  const issues: RuleIssue[] = [];
  const all = `${draft.subject}\n${draft.body}`;
  const lower = all.toLowerCase();

  const words = wordCount(draft.body);
  if (words > style.maxWords) {
    issues.push({
      rule: "too_long",
      message: `The body is ${words} words; the limit is ${style.maxWords}.`,
    });
  }
  const subjectWords = wordCount(draft.subject);
  if (subjectWords > style.maxSubjectWords) {
    issues.push({
      rule: "subject_too_long",
      message: `The subject is ${subjectWords} words; the limit is ${style.maxSubjectWords}.`,
    });
  }
  if (draft.subject.includes("!")) {
    issues.push({ rule: "subject_style", message: "The subject has an exclamation mark." });
  }
  for (const phrase of style.bannedPhrases) {
    if (lower.includes(phrase.toLowerCase())) {
      issues.push({ rule: "banned_phrase", message: `Uses the banned phrase "${phrase}".` });
    }
  }
  if (/[\u2013\u2014]/.test(all)) {
    issues.push({ rule: "dash", message: "Uses an em or en dash; use a comma or a period." });
  }
  if (!lower.includes(companyName.toLowerCase())) {
    issues.push({ rule: "company_missing", message: `Doesn't mention ${companyName}.` });
  }
  if (!draft.body.includes("?")) {
    issues.push({
      rule: "no_question",
      message: `Doesn't end with a question asking for ${style.callToAction}.`,
    });
  }

  const known = new Set(facts.map((f) => f.id));
  const used = draft.factIds.filter((id) => known.has(id));
  if (used.length === 0) {
    issues.push({ rule: "no_fact", message: "Doesn't use any of the verified facts." });
  }

  const cited = caseStudies.find((s) => s.slug === draft.caseStudy);
  if (!cited) {
    issues.push({
      rule: "unknown_case_study",
      message: `Cites "${draft.caseStudy}", which isn't one of the case studies provided.`,
    });
  } else if (!lower.includes(cited.customerName.toLowerCase())) {
    issues.push({
      rule: "case_study_unnamed",
      message: `Cites the ${cited.customerName} story but doesn't name ${cited.customerName}.`,
    });
  }

  // Numbers may come from any verified fact, the cited case study, or the seller's own words
  // (its pitch and call to action, e.g. "a 20-minute call").
  const sources = [
    ...facts.flatMap((f) => [f.summary, f.evidence, f.observedOn ?? ""]),
    ...(cited ? [cited.title, ...cited.passages] : []),
    seller.pitch,
    style.callToAction,
  ].join("\n");
  const allowed = new Set(numbersIn(sources));
  const ungrounded = [...new Set(numbersIn(all))].filter((n) => !allowed.has(n));
  if (ungrounded.length > 0) {
    issues.push({
      rule: "ungrounded_number",
      message: `States ${ungrounded.join(", ")}, which ${ungrounded.length === 1 ? "isn't" : "aren't"} in the facts or the cited case study.`,
    });
  }

  if (LINK_OR_EMAIL.test(draft.body)) {
    issues.push({ rule: "link_or_email", message: "Contains a link or an email address." });
  }
  const placeholders = (all.match(PLACEHOLDER) ?? []).filter((p) => !style.mergeFields.includes(p));
  if (placeholders.length > 0) {
    issues.push({
      rule: "placeholder",
      message: `Has unfilled placeholders: ${[...new Set(placeholders)].join(", ")}.`,
    });
  }
  return issues;
}
