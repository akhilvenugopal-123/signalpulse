/**
 * ICP fit scoring: a fixed points rubric over the verified research, written in code so every
 * score can be explained line by line and gives the same answer every time. The models find
 * and prove facts; this decides what they add up to.
 *
 *   funding 25 · enterprise push 25 · target regions 20 · relevant hiring 15 · qualification 15
 *
 * A company is disqualified when a verified qualification answer rules it out (Acme Trust: it
 * already has SOC 2), or when it scores below QUALIFY_AT.
 */
import { fundedSince } from "../icp/dates";
import type { Icp } from "../icp/schema";
import { normalizeRegions } from "../regions";
import type { ResearchResult } from "../research/agent";
import { UNKNOWN, type SellerProfile } from "../seller";
import type { Candidate } from "./prospect";

export const QUALIFY_AT = 60;

export interface ScoreItem {
  id: "funding" | "enterprise" | "regions" | "hiring" | "qualification";
  label: string;
  points: number;
  max: number;
  detail: string;
}

export interface LeadAssessment {
  domain: string;
  companyName: string;
  status: "qualified" | "disqualified";
  score: number;
  items: ScoreItem[];
  /** Why it was disqualified, in plain words. Empty when qualified. */
  reasons: string[];
}

function verifiedSignals(research: ResearchResult) {
  return research.checkedSignals
    .filter((c) => c.verdict.status === "verified")
    .map((c) => c.signal);
}

export function scoreLead(input: {
  icp: Icp;
  seller: SellerProfile;
  asOf: string;
  candidate: Candidate;
  research: ResearchResult;
}): LeadAssessment {
  const { icp, seller, candidate, research } = input;
  const report = research.report;
  const companyName = report?.companyName ?? candidate.name;
  if (!report) {
    return {
      domain: candidate.domain,
      companyName,
      status: "disqualified",
      score: 0,
      items: [],
      reasons: ["Research didn't produce a valid report"],
    };
  }
  const signals = verifiedSignals(research);
  const items: ScoreItem[] = [];

  // Funding: proven on the company's pages beats the company database's say-so.
  const since = fundedSince(icp, input.asOf);
  const funding = signals.find(
    (s) => s.type === "funding" && (!since || !s.observedOn || s.observedOn >= since),
  );
  const databaseSaysFunded = !since || candidate.latestFunding.announcedOn >= since;
  items.push({
    id: "funding",
    label: since ? `Raised money since ${since}` : "Funding",
    max: 25,
    ...(funding
      ? { points: 25, detail: funding.summary }
      : databaseSaysFunded
        ? { points: 10, detail: "Only the company database says so; not found on its pages" }
        : { points: 0, detail: "No recent funding" }),
  });

  // Enterprise push.
  if (icp.sellsToEnterprise) {
    const points = { yes: 25, unknown: 5, no: 0 }[report.sellsToEnterprise];
    const evidence = signals.find((s) => s.type === "product" || s.type === "customer_win");
    items.push({
      id: "enterprise",
      label: "Sells to enterprises",
      points,
      max: 25,
      detail:
        report.sellsToEnterprise === "yes"
          ? (evidence?.summary ?? "Enterprise plan or customers named on its site")
          : report.sellsToEnterprise === "no"
            ? "No enterprise plan or enterprise customers"
            : "Couldn't tell from its pages",
    });
  } else {
    items.push({
      id: "enterprise",
      label: "Sells to enterprises",
      points: 25,
      max: 25,
      detail: "Not required",
    });
  }

  // Target regions.
  const wanted = normalizeRegions(icp.sellsToRegions);
  const has = normalizeRegions(report.customerRegions);
  const overlap = wanted.filter((region) => has.includes(region));
  items.push({
    id: "regions",
    label: wanted.length ? `Customers in ${wanted.join(" or ")}` : "Customer regions",
    max: 20,
    ...(wanted.length === 0
      ? { points: 20, detail: "Not required" }
      : overlap.length > 0
        ? { points: 20, detail: `Customers in ${overlap.join(", ")}` }
        : {
            points: 0,
            detail: has.length
              ? `Customers only in ${report.customerRegions.join(", ")}`
              : "No customer regions named",
          }),
  });

  // Hiring for the roles that signal the seller's product. Matched in the quote from the page,
  // not the model's summary: a summary like "no security or compliance roles" contains the very
  // words being looked for.
  const hiring = signals.filter((s) => s.type === "hiring");
  const relevant = hiring.find((s) =>
    seller.relevantHiring.some((word) => s.evidence.toLowerCase().includes(word.toLowerCase())),
  );
  items.push({
    id: "hiring",
    label: "Hiring for relevant roles",
    max: 15,
    ...(relevant
      ? { points: 15, detail: relevant.summary }
      : hiring.length > 0
        ? { points: 5, detail: "Hiring, but not for relevant roles" }
        : { points: 0, detail: "No relevant open roles found" }),
  });

  // Qualification questions (verified answers only; the rest are "unknown").
  const reasons: string[] = [];
  const unknown: string[] = [];
  for (const criterion of seller.qualification) {
    const check = research.qualification.find((q) => q.id === criterion.id);
    const answer = check?.answer ?? UNKNOWN;
    if (answer === UNKNOWN) unknown.push(criterion.id);
    else if (criterion.disqualifyIf.includes(answer)) {
      reasons.push(`${criterion.question} Verified answer: ${answer.replace(/_/g, " ")}`);
    }
  }
  items.push({
    id: "qualification",
    label: "Qualification questions",
    max: 15,
    ...(reasons.length > 0
      ? { points: 0, detail: reasons.join("; ") }
      : unknown.length === 0
        ? { points: 15, detail: "All answered from the company's own pages" }
        : { points: 5, detail: `Couldn't confirm: ${unknown.join(", ")}` }),
  });

  const score = items.reduce((total, item) => total + item.points, 0);
  if (score < QUALIFY_AT) {
    const weakest = items
      .filter((item) => item.points < item.max / 2)
      .map((item) => item.detail.charAt(0).toLowerCase() + item.detail.slice(1));
    reasons.push(`Scored ${score}/100, below ${QUALIFY_AT}: ${weakest.join("; ")}`);
  }
  return {
    domain: candidate.domain,
    companyName,
    status: reasons.length > 0 ? "disqualified" : "qualified",
    score,
    items,
    reasons,
  };
}
