/**
 * Test fixtures: a scripted campaign that needs no model. The researcher reads each company's
 * trust page and reports what it says, the copywriter cites the first case study offered, and
 * the critic gives full marks. Shared by the campaign and AG-UI tests; not exported.
 */
import type { CompletionRequest } from "@signalpulse/llm";
import type { FakeTurn } from "@signalpulse/llm/testing";
import { findCompanyBySlug } from "@signalpulse/sandbox";

import { EXPECTED_DEMO_ICP } from "../icp/demo-expectation";
import { SUBMIT_REPORT_TOOL } from "../research/prompt";
import type { ResearchReport } from "../research/report";

/** What each company's trust page lets a careful researcher say. */
export const TRUST: Record<string, { soc2: [string, string]; iso27001?: [string, string] }> = {
  supportbay: {
    soc2: ["planned", "SOC 2 Type II: planned. Our first audit window opens in Q1 2027."],
    iso27001: ["no", "ISO 27001: not yet."],
  },
  talentgrid: { soc2: ["none", "SOC 2: not yet. We are building our security programme."] },
  tallyverse: {
    soc2: ["certified", "Tallyverse holds a SOC 2 Type II report"],
    iso27001: ["certified", "and is ISO 27001 certified"],
  },
};

/** A scripted copywriter: cites the first case study offered and the first fact. */
export function scriptedEmail(request: CompletionRequest): string {
  const prompt = request.messages[0]!.content as string;
  const company = /Write the email to (.+)\.$/m.exec(prompt)![1]!;
  const slug = /^\[([a-z0-9-]+)\] /m.exec(prompt)![1]!;
  const customer = slug.charAt(0).toUpperCase() + slug.slice(1).split("-")[0]!;
  return JSON.stringify({
    subject: `${company} and SOC 2`,
    body:
      `Hi {{first_name}},\n\n${company}'s security page says SOC 2 isn't done yet, and enterprise ` +
      `buyers ask for it. ${customer} got there with Acme Trust.\n\nOpen to a 20-minute call?\n\n{{sender_name}}`,
    factIds: ["F1"],
    caseStudy: slug,
  });
}

export const ALL_FIVES = {
  scores: { specificity: 5, relevance: 5, accuracy: 5, clarity: 5, tone: 5 },
  feedback: [],
};

/**
 * A scripted researcher: reads the trust page, then reports what it says. `lessons` is what the
 * preference learner proposes after a review.
 */
export function scriptedModel(failFirst: string, lessons: string[] = []) {
  const turns = new Map<string, number>();
  return (request: CompletionRequest): string | FakeTurn => {
    if (request.system?.startsWith("You write cold emails")) return scriptedEmail(request);
    if (request.system?.startsWith("You review cold sales emails")) {
      return JSON.stringify(ALL_FIVES);
    }
    if (request.system?.startsWith("You keep a short list")) {
      return JSON.stringify({ preferences: lessons });
    }
    if (request.jsonSchema) return JSON.stringify(EXPECTED_DEMO_ICP);
    const domain = /Research one company, ([a-z]+)\.example/.exec(request.system ?? "")![1]!;
    const turn = (turns.get(domain) ?? 0) + 1;
    turns.set(domain, turn);
    if (domain === failFirst && turn === 1) throw new Error("Gemini rate limit hit");
    if (turn === 1 || (domain === failFirst && turn === 2)) {
      return {
        toolCalls: [{ name: "fetch_page", args: { url: `https://${domain}.example/security` } }],
      };
    }
    const company = findCompanyBySlug(domain)!;
    const trust = TRUST[domain];
    const url = `https://${domain}.example/security`;
    const answer = (entry?: [string, string]) =>
      entry ? { answer: entry[0], evidence: entry[1], sourceUrl: url } : { answer: "unknown" };
    const report: ResearchReport = {
      companyName: company.name,
      summary: company.tagline,
      sellsToEnterprise: company.enterprise.plan ? "yes" : "no",
      customerRegions: company.enterprise.customerRegions,
      qualification: { soc2: answer(trust?.soc2), iso27001: answer(trust?.iso27001) },
      signals: [],
    };
    return {
      toolCalls: [{ name: SUBMIT_REPORT_TOOL, args: report as unknown as Record<string, unknown> }],
    };
  };
}
