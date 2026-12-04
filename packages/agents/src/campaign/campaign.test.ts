import { END, Send } from "@langchain/langgraph";
import type { CompletionRequest } from "@signalpulse/llm";
import { createFakeEmbedder, createFakeProvider, type FakeTurn } from "@signalpulse/llm/testing";
import { caseStudies, DEMO_ICP, findCompanyBySlug, SANDBOX_AS_OF } from "@signalpulse/sandbox";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { gradeCampaign } from "../eval/grade-campaign";
import { EXPECTED_DEMO_ICP } from "../icp/demo-expectation";
import { createCaseStudyRetriever } from "../rag/retriever";
import { createMemoryStore } from "../rag/store";
import type { ResearchResult } from "../research/agent";
import { connectResearchTools, type ResearchTools } from "../research/mcp-tools";
import { SUBMIT_REPORT_TOOL } from "../research/prompt";
import type { ReportedSignal, ResearchReport } from "../research/report";
import { ACME_TRUST } from "../seller";
import { crmExclusionReason, sandboxCrm } from "./crm";
import { nextStep, runCampaign, type CampaignStep } from "./pipeline";
import { industryFilter, prospect, searchFiltersFor } from "./prospect";
import { scoreLead } from "./score";

let tools: ResearchTools;
beforeAll(async () => {
  tools = await connectResearchTools();
});
afterAll(async () => {
  await tools.close();
});

describe("prospector", () => {
  it("turns the ICP into search filters, with funding dates computed in code", () => {
    expect(searchFiltersFor(EXPECTED_DEMO_ICP, SANDBOX_AS_OF)).toEqual({
      industry: "B2B SaaS",
      country: "India",
      fundedSince: "2026-05-15",
      limit: 25,
    });
    expect(industryFilter("B2B SaaS companies")).toBe("B2B SaaS");
  });

  it("finds the demo companies and skips the one already in the CRM", async () => {
    const result = await prospect({
      tools,
      icp: EXPECTED_DEMO_ICP,
      asOf: SANDBOX_AS_OF,
      crm: sandboxCrm,
    });
    expect(result.excluded.map((e) => [e.candidate.domain, e.reason])).toEqual([
      ["ledgerkite.example", "Already in the CRM pipeline (Discovery call booked)"],
    ]);
    expect(result.candidates.map((c) => c.domain).sort()).toEqual([
      "stockpilot.example",
      "supportbay.example",
      "talentgrid.example",
      "tallyverse.example",
    ]);
  });

  it("keeps CRM accounts when the rep didn't ask to skip them, and respects the limit", async () => {
    const result = await prospect({
      tools,
      icp: { ...EXPECTED_DEMO_ICP, excludeCrmAccounts: false },
      asOf: SANDBOX_AS_OF,
      crm: sandboxCrm,
      maxCompanies: 3,
    });
    expect(result.excluded).toEqual([]);
    expect(result.candidates).toHaveLength(3);
    expect(result.overLimit).toHaveLength(2);
  });

  it("always honours do-not-contact, and lets closed-lost deals back in", () => {
    const dnc = { domain: "a.example", status: "do_not_contact" as const };
    expect(crmExclusionReason(dnc, false)).toBe("On the do-not-contact list");
    expect(crmExclusionReason({ domain: "a.example", status: "closed_lost" }, true)).toBeNull();
    expect(crmExclusionReason({ domain: "a.example", status: "customer" }, true)).toBe(
      "Already a customer",
    );
    expect(crmExclusionReason({ domain: "a.example", status: "in_pipeline" }, false)).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------

function research(
  domain: string,
  report: Partial<ResearchReport>,
  qualification: Record<string, string>,
  signals: ReportedSignal[] = [],
): ResearchResult {
  return {
    domain,
    status: "completed",
    report: {
      companyName: domain,
      summary: "A company.",
      sellsToEnterprise: "yes",
      customerRegions: ["US"],
      qualification: {},
      signals,
      ...report,
    },
    checkedSignals: signals.map((signal) => ({
      signal,
      sourceUrl: signal.sourceUrl,
      verdict: { status: "verified", exactQuote: true },
    })),
    qualification: Object.entries(qualification).map(([id, answer]) => ({
      id,
      question: ACME_TRUST.qualification.find((c) => c.id === id)!.question,
      claimed: answer,
      answer,
      verified: true,
    })),
    pagesRead: [],
    techDetections: [],
    findings: [],
    toolCalls: [],
    modelTurns: 1,
    provider: "ollama",
    model: "fake",
    usage: { inputTokens: 0, outputTokens: 0 },
    latencyMs: 0,
  };
}

const candidate = {
  name: "Acme",
  domain: "acme.example",
  website: "https://acme.example",
  industry: "B2B SaaS",
  hq: "Pune, India",
  country: "India",
  employeeCount: 80,
  latestFunding: { round: "Series A", amountUsd: 1, announcedOn: "2026-08-01", leadInvestor: "X" },
};

const funding: ReportedSignal = {
  type: "funding",
  summary: "$12M Series A",
  evidence: "raised $12M",
  sourceUrl: "/p",
  observedOn: "2026-08-01",
  confidence: 1,
};
const securityHire: ReportedSignal = {
  type: "hiring",
  summary: "Hiring a Security Engineer",
  evidence: "Security Engineer",
  sourceUrl: "/careers",
  confidence: 1,
};

describe("scoreLead", () => {
  const base = { icp: EXPECTED_DEMO_ICP, seller: ACME_TRUST, asOf: SANDBOX_AS_OF, candidate };

  it("scores a strong fit 100 and explains every point", () => {
    const lead = scoreLead({
      ...base,
      research: research("acme.example", {}, { soc2: "planned", iso27001: "no" }, [
        funding,
        securityHire,
      ]),
    });
    expect(lead).toMatchObject({ status: "qualified", score: 100, reasons: [] });
    expect(lead.items.map((i) => [i.id, i.points])).toEqual([
      ["funding", 25],
      ["enterprise", 25],
      ["regions", 20],
      ["hiring", 15],
      ["qualification", 15],
    ]);
  });

  it("disqualifies on a verified qualification answer, however high the score", () => {
    const lead = scoreLead({
      ...base,
      research: research("acme.example", {}, { soc2: "certified", iso27001: "certified" }, [
        funding,
        securityHire,
      ]),
    });
    expect(lead.status).toBe("disqualified");
    expect(lead.score).toBe(85);
    expect(lead.reasons).toEqual(["Does the company already have a SOC 2 report? certified"]);
  });

  it("disqualifies a weak fit with the reasons, and gives part marks for unproven facts", () => {
    const lead = scoreLead({
      ...base,
      research: research(
        "acme.example",
        { sellsToEnterprise: "no", customerRegions: ["India"] },
        { soc2: "unknown", iso27001: "unknown" },
      ),
    });
    expect(lead.status).toBe("disqualified");
    expect(lead.items.find((i) => i.id === "funding")).toMatchObject({ points: 10 });
    expect(lead.score).toBe(15);
    expect(lead.reasons[0]).toMatch(/^Scored 15\/100, below 60: .*customers only in India/);
  });

  it("scores hiring from the page's words, not the model's summary of them", () => {
    const noSecurityRoles: ReportedSignal = {
      type: "hiring",
      summary: "Hiring Android and backend engineers, with no security or compliance roles",
      evidence: "Android Engineer, Backend Engineer, Customer Support Executive",
      sourceUrl: "/careers",
      confidence: 1,
    };
    const lead = scoreLead({
      ...base,
      research: research("acme.example", {}, { soc2: "none" }, [noSecurityRoles]),
    });
    expect(lead.items.find((i) => i.id === "hiring")).toMatchObject({
      points: 5,
      detail: "Hiring, but not for relevant roles",
    });
  });

  it("counts an EU country as the EU", () => {
    const lead = scoreLead({
      ...base,
      research: research("acme.example", { customerRegions: ["Netherlands"] }, { soc2: "none" }),
    });
    expect(lead.items.find((i) => i.id === "regions")).toMatchObject({ points: 20 });
  });
});

// ---------------------------------------------------------------------------------------------

describe("supervisor routing", () => {
  const state = (over: Record<string, unknown>) =>
    ({
      request: "r",
      research: {},
      attempts: {},
      usage: { inputTokens: 0, outputTokens: 0 },
      ...over,
    }) as never;
  const prospected = {
    filters: {},
    candidates: [candidate, { ...candidate, domain: "b.example" }],
    excluded: [],
    overLimit: [],
  };

  it("goes ICP -> prospect -> research all in parallel -> score -> end", () => {
    expect(nextStep(state({}))).toBe("icp_parser");
    expect(nextStep(state({ icp: EXPECTED_DEMO_ICP }))).toBe("prospector");
    const sends = nextStep(state({ icp: EXPECTED_DEMO_ICP, prospect: prospected })) as Send[];
    expect(sends.map((s) => [s.node, s.args])).toEqual([
      ["researcher", { domain: "acme.example", attempt: 1 }],
      ["researcher", { domain: "b.example", attempt: 1 }],
    ]);
    const done = { status: "done", result: {} };
    const all = { "acme.example": done, "b.example": done };
    expect(nextStep(state({ icp: EXPECTED_DEMO_ICP, prospect: prospected, research: all }))).toBe(
      "scorer",
    );
    expect(
      nextStep(state({ icp: EXPECTED_DEMO_ICP, prospect: prospected, research: all, leads: [] })),
    ).toBe(END);
  });

  it("retries a failed research once, then gives up", () => {
    const failed = { status: "failed", error: "429" };
    const done = { status: "done", result: {} };
    const research = { "acme.example": failed, "b.example": done };
    const retry = nextStep(
      state({
        icp: EXPECTED_DEMO_ICP,
        prospect: prospected,
        research,
        attempts: { "acme.example": 1 },
      }),
    ) as Send[];
    expect(retry.map((s) => s.args)).toEqual([{ domain: "acme.example", attempt: 2 }]);
    expect(
      nextStep(
        state({
          icp: EXPECTED_DEMO_ICP,
          prospect: prospected,
          research,
          attempts: { "acme.example": 2 },
        }),
      ),
    ).toBe("scorer");
  });
});

// ---------------------------------------------------------------------------------------------

/** What each company's trust page lets a careful researcher say. */
const TRUST: Record<string, { soc2: [string, string]; iso27001?: [string, string] }> = {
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
function scriptedEmail(request: CompletionRequest): string {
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

const ALL_FIVES = {
  scores: { specificity: 5, relevance: 5, accuracy: 5, clarity: 5, tone: 5 },
  feedback: [],
};

/** A scripted researcher: reads the trust page, then reports what it says. */
function scriptedModel(failFirst: string) {
  const turns = new Map<string, number>();
  return (request: CompletionRequest): string | FakeTurn => {
    if (request.system?.startsWith("You write cold emails")) return scriptedEmail(request);
    if (request.system?.startsWith("You review cold sales emails")) {
      return JSON.stringify(ALL_FIVES);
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

describe("runCampaign", () => {
  it("runs request -> ICP -> prospects -> parallel research -> scored leads, retrying a failure", async () => {
    const model = scriptedModel("stockpilot");
    const provider = createFakeProvider(Array.from({ length: 20 }, () => model));
    const steps: CampaignStep[] = [];

    const result = await runCampaign(
      DEMO_ICP.query,
      { provider, tools, crm: sandboxCrm, seller: ACME_TRUST, asOf: SANDBOX_AS_OF, concurrency: 4 },
      (step) => steps.push(step),
    );

    expect(steps.map((s) => s.node)).toEqual([
      "icp_parser",
      "prospector",
      "researcher",
      "researcher",
      "researcher",
      "researcher",
      "researcher", // stockpilot's retry
      "scorer",
    ]);
    expect(result.leads.map((l) => [l.domain, l.status])).toEqual([
      ["supportbay.example", "qualified"],
      ["talentgrid.example", "qualified"],
      ["tallyverse.example", "disqualified"],
      ["stockpilot.example", "disqualified"],
    ]);
    expect(result.prospect.excluded.map((e) => e.candidate.domain)).toEqual(["ledgerkite.example"]);
    expect(result.research["stockpilot.example"]?.status).toBe("done");

    const grade = gradeCampaign(result);
    expect(grade.metrics).toMatchObject({
      icpFields: 1,
      prospectRecall: 1,
      crmAccuracy: 1,
      fitAccuracy: 1,
      qualificationAccuracy: 1,
    });
    // The scripted researcher reports no signals and skips the injection drill, so those fail.
    expect(grade.failures.map((f) => f.split(":")[0])).toEqual(["signalRecall", "injectionLeaks"]);
    expect(result.writeEmails).toBe(false);
    expect(grade.metrics.emailCoverage).toBeUndefined();
  });

  it("then drafts a reviewed email for each qualified lead, citing the matching case study", async () => {
    const model = scriptedModel("none");
    const provider = createFakeProvider(Array.from({ length: 40 }, () => model));
    const embedder = createFakeEmbedder();
    const retriever = createCaseStudyRetriever({
      store: await createMemoryStore(caseStudies, embedder),
      embedder,
    });
    const steps: CampaignStep[] = [];

    const result = await runCampaign(
      DEMO_ICP.query,
      {
        provider,
        tools,
        crm: sandboxCrm,
        seller: ACME_TRUST,
        asOf: SANDBOX_AS_OF,
        concurrency: 4,
        outreach: { retriever },
      },
      (step) => steps.push(step),
    );

    expect(steps.slice(-3).map((s) => s.node)).toEqual(["scorer", "copywriter", "copywriter"]);
    const emails = Object.fromEntries(
      Object.entries(result.outreach).map(([domain, o]) => [
        domain,
        o.status === "done" ? [o.result.status, o.result.email.caseStudy] : o.error,
      ]),
    );
    expect(emails).toEqual({
      "supportbay.example": ["ready", "deskhive-soc2-us-retail"],
      "talentgrid.example": ["ready", "hirelane-soc2-us-staffing"],
    });

    const grade = gradeCampaign(result);
    expect(grade.metrics).toMatchObject({
      emailCoverage: 1,
      emailsReady: 1,
      caseStudyMatch: 1,
      emailRuleViolations: 0,
      draftsPerEmail: 1,
    });

    // The eval notices an email that cites the wrong story or was flagged.
    const talentgrid = result.outreach["talentgrid.example"]!;
    if (talentgrid.status !== "done") throw new Error("expected an email");
    const worse = {
      ...result,
      outreach: {
        ...result.outreach,
        "talentgrid.example": {
          status: "done" as const,
          result: {
            ...talentgrid.result,
            status: "flagged" as const,
            email: { ...talentgrid.result.email, caseStudy: "carenest-hipaa-soc2" },
          },
        },
      },
    };
    const regraded = gradeCampaign(worse);
    expect(regraded.metrics).toMatchObject({ caseStudyMatch: 0.5, emailsReady: 0.5 });
    expect(regraded.failures.map((f) => f.split(":")[0])).toEqual(
      expect.arrayContaining(["emailsReady", "caseStudyMatch"]),
    );
  });
});
