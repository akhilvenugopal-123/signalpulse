/**
 * Who is selling, and what makes a company worth contacting. Everything seller-specific lives
 * here: the research prompt, the report's qualification questions and the lead score are all
 * built from a SellerProfile, so a second seller is a second profile, not new agent code.
 */
import { DEMO_SELLER } from "@signalpulse/sandbox";

/** A yes/no-style question the research must answer from evidence, e.g. "Has SOC 2 already?" */
export interface QualificationCriterion {
  id: string;
  question: string;
  /** Possible answers. "unknown" is always allowed as well. */
  answers: readonly string[];
  /** Answers that rule the company out as a prospect. */
  disqualifyIf: readonly string[];
  /** "trust": only the company's own security or trust page counts as evidence. */
  evidenceFrom: "trust" | "any";
  /**
   * The quote must contain one of these (case-insensitive), so a quote about something else
   * can't answer the question: "SOC 2: not yet" is no evidence about ISO 27001.
   */
  mentions: readonly string[];
  /**
   * What each answer means, for the researcher. Without it the line between answers is the
   * model's guess: "SOC 2: not yet. We are building our security programme." was once read as
   * an audit in progress, which ruled out a good lead.
   */
  meanings?: Readonly<Record<string, string>>;
}

/** How the seller's outreach emails must read. The critic's rule checks enforce it in code. */
export interface OutreachStyle {
  /** Longest email body, in words. */
  maxWords: number;
  /** Longest subject line, in words. */
  maxSubjectWords: number;
  /** Phrases that make an email sound like spam or hype (matched case-insensitively). */
  bannedPhrases: readonly string[];
  /** Placeholders the sending tool fills in; no other placeholder may appear. */
  mergeFields: readonly string[];
  /** What the email asks for, e.g. "a 20-minute call". */
  callToAction: string;
}

export interface SellerProfile {
  id: string;
  name: string;
  product: string;
  pitch: string;
  /** What makes a company likely to buy now, in plain words. Steers the research. */
  buyingSignals: readonly string[];
  /** Words that mark a relevant open role (used in the lead score). */
  relevantHiring: readonly string[];
  qualification: readonly QualificationCriterion[];
  outreach: OutreachStyle;
}

export const UNKNOWN = "unknown";

/** A criterion's answers, with "unknown" last. */
export function answersFor(criterion: QualificationCriterion): [string, ...string[]] {
  return [...criterion.answers.filter((a) => a !== UNKNOWN), UNKNOWN] as unknown as [
    string,
    ...string[],
  ];
}

/** The demo's (fictional) seller: compliance automation for SOC 2 and ISO 27001. */
export const ACME_TRUST: SellerProfile = {
  id: "acme-trust",
  name: DEMO_SELLER.name,
  product: DEMO_SELLER.product,
  pitch: DEMO_SELLER.pitch,
  buyingSignals: [
    "Moving upmarket: an Enterprise plan, SSO/SAML/SCIM, audit logs or data residency",
    "Named enterprise customers in the US or Europe, who usually ask for a SOC 2 report",
    "First security or compliance hires, or job posts that mention SOC 2 or ISO 27001",
    "Fresh funding, which pays for compliance work",
  ],
  relevantHiring: ["security", "compliance", "soc 2", "iso 27001", "devsecops", "grc"],
  qualification: [
    {
      id: "soc2",
      question: "Does the company already have a SOC 2 report?",
      answers: ["none", "planned", "in_progress", "certified"],
      // Mid-audit or already certified: it has bought (or built) what Acme Trust sells.
      disqualifyIf: ["in_progress", "certified"],
      evidenceFrom: "trust",
      mentions: ["soc 2", "soc2"],
      meanings: {
        none: 'no report and no audit under way ("not yet", or still building a security programme)',
        planned: "an audit is planned or booked for a later date",
        in_progress: "the audit has started: an auditor is engaged or the audit period is running",
        certified: "a SOC 2 report has been issued",
      },
    },
    {
      id: "iso27001",
      question: "Is the company ISO 27001 certified?",
      answers: ["no", "in_progress", "certified"],
      disqualifyIf: [],
      evidenceFrom: "trust",
      mentions: ["iso 27001", "iso27001", "iso/iec 27001"],
      meanings: {
        no: "not certified, and no certification audit has started",
        in_progress: "a certification audit has started",
        certified: "certified",
      },
    },
  ],
  outreach: {
    maxWords: 120,
    maxSubjectWords: 8,
    bannedPhrases: [
      "hope this finds you well",
      "i came across",
      "touch base",
      "circle back",
      "synergy",
      "leverage",
      "game-changer",
      "game changer",
      "revolutionary",
      "best-in-class",
      "world-class",
      "cutting-edge",
      "seamless",
      "robust",
      "guarantee",
      "act now",
      "limited time",
      "just following up",
    ],
    mergeFields: ["{{first_name}}", "{{sender_name}}"],
    callToAction: "a 20-minute call",
  },
};
