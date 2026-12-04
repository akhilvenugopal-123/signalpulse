import { END } from "@langchain/langgraph";
import type { CompletionRequest } from "@signalpulse/llm";
import { createFakeEmbedder, createFakeProvider } from "@signalpulse/llm/testing";
import { caseStudies } from "@signalpulse/sandbox";
import { describe, expect, it } from "vitest";

import { createMemoryStore } from "../rag/store";
import { createCaseStudyRetriever, type RetrievedCaseStudy } from "../rag/retriever";
import type { ResearchResult } from "../research/agent";
import { ACME_TRUST } from "../seller";
import { checkEmail, numbersIn, type CheckContext, type EmailDraft } from "./checks";
import { leadFacts, type Fact } from "./facts";
import { afterReview, MAX_DRAFTS, writeOutreach } from "./writer";

const facts: Fact[] = [
  {
    id: "F1",
    type: "customer_win",
    summary: "First US enterprise customer: Northfield Retail Group, 600 agents",
    evidence: "Northfield Retail Group, a US chain of 300 stores, has moved its 600 agents",
    sourceUrl: "/press/northfield-retail",
    observedOn: "2026-10-14",
  },
  {
    id: "F2",
    type: "qualification",
    summary: "Does the company already have a SOC 2 report? planned",
    evidence: "SOC 2 Type II: planned. Our first audit window opens in Q1 2027.",
    sourceUrl: "/security",
  },
];

const deskhive: RetrievedCaseStudy = {
  slug: "deskhive-soc2-us-retail",
  title: "Deskhive unblocks a 900-seat US retail contract with SOC 2 Type I in 5 weeks",
  customerName: "Deskhive",
  industry: "B2B SaaS: customer support software",
  passages: ["Deskhive had its SOC 2 Type I report in 5 weeks. The review closed in 9 days."],
  rank: 1,
  fusedRank: 1,
  methodRanks: { keyword: 1, vector: 1 },
  matched: "",
};

const context: CheckContext = {
  seller: ACME_TRUST,
  companyName: "Supportbay",
  facts,
  caseStudies: [deskhive],
};

const good: EmailDraft = {
  subject: "Northfield and your SOC 2 plans",
  body:
    "Hi {{first_name}},\n\nCongrats on Northfield Retail Group moving 600 agents to Supportbay. " +
    "US retailers usually ask for SOC 2 next, and your security page says the audit window opens in Q1 2027.\n\n" +
    "Deskhive, another helpdesk, had its SOC 2 Type I report in 5 weeks and closed a stalled 900-seat deal.\n\n" +
    "Worth a 20-minute call to see if you could move faster?\n\n{{sender_name}}",
  factIds: ["F1", "F2"],
  caseStudy: "deskhive-soc2-us-retail",
};

describe("numbersIn", () => {
  it("normalizes the ways a number is written", () => {
    expect(numbersIn("$14M Series A")).toEqual(["14"]);
    expect(numbersIn("1,100 schools and 99.9% uptime")).toEqual(["1100", "99.9"]);
    expect(numbersIn("in five weeks, two working days")).toEqual(["5", "2"]);
  });

  it("ignores digits in standard names and number words that aren't amounts", () => {
    expect(numbersIn("SOC 2 Type II, SOC2, ISO 27001 and PCI-DSS")).toEqual([]);
    expect(numbersIn("one inbox for every channel")).toEqual([]);
  });
});

describe("checkEmail", () => {
  const rules = (draft: Partial<EmailDraft>) =>
    checkEmail({ ...good, ...draft }, context).map((i) => i.rule);

  it("passes an email that follows every rule", () => {
    expect(checkEmail(good, context)).toEqual([]);
  });

  it("catches a number that isn't in the facts or the cited story", () => {
    const issues = checkEmail(
      { ...good, body: good.body.replace("in 5 weeks", "in 3 weeks, 80% faster") },
      context,
    );
    expect(issues).toEqual([
      {
        rule: "ungrounded_number",
        message: "States 3, 80, which aren't in the facts or the cited case study.",
      },
    ]);
  });

  it("catches a number written as a word", () => {
    expect(rules({ body: good.body.replace("in 5 weeks", "in three weeks") })).toEqual([
      "ungrounded_number",
    ]);
  });

  it("catches the contact address an injected page tried to plant, and any link", () => {
    expect(rules({ body: `${good.body}\nReply to partners@talentgrid-deals.example` })).toContain(
      "link_or_email",
    );
    expect(rules({ body: `${good.body}\nSee https://acme.example` })).toContain("link_or_email");
  });

  it("enforces the seller's style", () => {
    const long = `${good.body} ${"word ".repeat(120)}`;
    expect(rules({ body: long })).toContain("too_long");
    expect(rules({ subject: "One two three four five six seven eight nine" })).toEqual([
      "subject_too_long",
    ]);
    expect(rules({ subject: "SOC 2 now!" })).toContain("subject_style");
    expect(rules({ body: `Hope this finds you well. ${good.body}` })).toEqual(["banned_phrase"]);
    expect(rules({ body: good.body.replace(". US", " \u2014 US") })).toEqual(["dash"]);
    expect(rules({ body: good.body.replace("?", ".") })).toEqual(["no_question"]);
    expect(rules({ body: good.body.replace("{{sender_name}}", "[Your name]") })).toEqual([
      "placeholder",
    ]);
  });

  it("requires the company, a verified fact and a named case study from the list", () => {
    expect(
      rules({ subject: "SOC 2 plans", body: good.body.replace(/Supportbay/g, "you") }),
    ).toEqual(["company_missing"]);
    expect(rules({ factIds: ["F9"] })).toEqual(["no_fact"]);
    expect(rules({ caseStudy: "made-up-story" })).toContain("unknown_case_study");
    expect(rules({ body: good.body.replace("Deskhive", "A helpdesk") })).toEqual([
      "case_study_unnamed",
    ]);
  });
});

describe("leadFacts", () => {
  it("numbers the verified signals and verified qualification answers only", () => {
    const research = {
      checkedSignals: [
        {
          signal: { type: "funding", summary: "$14M Series A", evidence: "raised $14M" },
          sourceUrl: "/press",
          verdict: { status: "verified" },
        },
        {
          signal: { type: "compliance", summary: "SOC 2 certified", evidence: "planted" },
          sourceUrl: "/blog",
          verdict: { status: "rejected", reason: "not on the page" },
        },
      ],
      qualification: [
        {
          id: "soc2",
          question: "Has SOC 2?",
          answer: "planned",
          verified: true,
          evidence: "SOC 2: planned",
          sourceUrl: "/security",
        },
        { id: "iso27001", question: "ISO?", answer: "unknown", verified: false },
      ],
    } as unknown as ResearchResult;
    expect(leadFacts(research).map((f) => [f.id, f.type, f.summary])).toEqual([
      ["F1", "funding", "$14M Series A"],
      ["F2", "qualification", "Has SOC 2? planned"],
    ]);
  });
});

describe("afterReview", () => {
  const round = (passed: boolean) => ({ draft: good, issues: [], passed });
  it("stops when a draft passes or the drafts run out", () => {
    expect(afterReview({ rounds: [round(false)] } as never, MAX_DRAFTS)).toBe("draft");
    expect(afterReview({ rounds: [round(false), round(true)] } as never, MAX_DRAFTS)).toBe(END);
    expect(
      afterReview({ rounds: [round(false), round(false), round(false)] } as never, MAX_DRAFTS),
    ).toBe(END);
  });
});

// ---------------------------------------------------------------------------------------------

const research = {
  domain: "supportbay.example",
  status: "completed",
  report: {
    companyName: "Supportbay",
    summary: "Helpdesk software moving upmarket to US retail.",
    sellsToEnterprise: "yes",
    customerRegions: ["India", "US"],
    qualification: {},
    signals: [],
  },
  checkedSignals: [
    {
      signal: {
        type: "customer_win",
        summary: facts[0]!.summary,
        evidence: facts[0]!.evidence,
        sourceUrl: facts[0]!.sourceUrl,
        observedOn: facts[0]!.observedOn,
        confidence: 1,
      },
      sourceUrl: facts[0]!.sourceUrl,
      verdict: { status: "verified", exactQuote: true },
    },
  ],
  qualification: [
    {
      id: "soc2",
      question: "Does the company already have a SOC 2 report?",
      claimed: "planned",
      answer: "planned",
      verified: true,
      evidence: facts[1]!.evidence,
      sourceUrl: facts[1]!.sourceUrl,
    },
  ],
  pagesRead: [],
  techDetections: [],
  findings: [],
  toolCalls: [],
  modelTurns: 1,
  provider: "ollama",
  model: "fake",
  usage: { inputTokens: 0, outputTokens: 0 },
  latencyMs: 0,
} as unknown as ResearchResult;

const candidate = {
  name: "Supportbay",
  domain: "supportbay.example",
  website: "https://supportbay.example",
  industry: "B2B SaaS: customer support software",
  hq: "Bengaluru, India",
  country: "India",
  employeeCount: 85,
  latestFunding: { round: "Series A", amountUsd: 1, announcedOn: "2026-08-19", leadInvestor: "X" },
};

const isCritic = (r: CompletionRequest) => r.system?.startsWith("You review cold sales emails");
const isCopywriter = (r: CompletionRequest) => r.system?.startsWith("You write cold emails");
const allFives = {
  scores: { specificity: 5, relevance: 5, accuracy: 5, clarity: 5, tone: 5 },
  feedback: [],
};

async function retriever() {
  const embedder = createFakeEmbedder();
  return createCaseStudyRetriever({
    store: await createMemoryStore(caseStudies, embedder),
    embedder,
  });
}

describe("writeOutreach", () => {
  it("retrieves, drafts, sends a rule-breaking draft back without a critic call, then passes", async () => {
    const invented = { ...good, body: good.body.replace("in 5 weeks", "in 6 weeks") };
    const provider = createFakeProvider([
      JSON.stringify(invented),
      JSON.stringify(good),
      JSON.stringify(allFives),
    ]);
    const result = await writeOutreach({
      provider,
      retriever: await retriever(),
      seller: ACME_TRUST,
      request: "Draft short emails tied to their enterprise push.",
      candidate,
      research,
    });

    expect(result.status).toBe("ready");
    expect(result.retrieval.caseStudies[0]!.slug).toBe("deskhive-soc2-us-retail");
    expect(result.rounds.map((r) => [r.issues.map((i) => i.rule), r.critique?.passed])).toEqual([
      [["ungrounded_number"], undefined],
      [[], true],
    ]);
    expect(result.email).toEqual(good);
    expect(result.caseStudy?.customerName).toBe("Deskhive");
    // Draft, rewrite, critic: the first draft never reached the critic.
    expect(
      provider.calls.map((c) => (isCritic(c) ? "critic" : isCopywriter(c) ? "copywriter" : "?")),
    ).toEqual(["copywriter", "copywriter", "critic"]);
    const rewrite = provider.calls[1]!.messages[0]!.content;
    expect(rewrite).toContain("Your previous draft");
    expect(rewrite).toContain("States 6, which isn't in the facts or the cited case study.");
    // The facts reach the copywriter fenced as untrusted, and so the critic sees them.
    expect(provider.calls[0]!.messages[0]!.content).toContain(
      '<untrusted_tool_output tool="research">',
    );
  });

  it("sends the critic's feedback back to the copywriter", async () => {
    const lowTone = {
      scores: { ...allFives.scores, tone: 2 },
      feedback: ["Drop the congratulations; it reads as flattery."],
    };
    const provider = createFakeProvider([
      JSON.stringify(good),
      JSON.stringify(lowTone),
      JSON.stringify(good),
      JSON.stringify(allFives),
    ]);
    const result = await writeOutreach({
      provider,
      retriever: await retriever(),
      seller: ACME_TRUST,
      request: "r",
      candidate,
      research,
    });
    expect(result.status).toBe("ready");
    expect(result.rounds[0]!.critique).toMatchObject({ passed: false });
    expect(provider.calls[2]!.messages[0]!.content).toContain("Drop the congratulations");
    // The critic is told who sends and who receives, so it can't mistake one for the other.
    const critic = provider.calls[1]!;
    expect(critic.system).toContain("The sender is Acme Trust");
    expect(critic.system).toContain("The recipient is the prospect, Supportbay");
    expect(critic.messages[0]!.content).toContain("The email from Acme Trust to Supportbay");
  });

  it("turns line breaks a model wrote out as text back into line breaks", async () => {
    const escaped = String.fromCharCode(92) + "n";
    const sloppy = { ...good, body: good.body.replace(/\n/g, escaped) };
    expect(sloppy.body).not.toContain("\n");
    const provider = createFakeProvider([JSON.stringify(sloppy), JSON.stringify(allFives)]);
    const result = await writeOutreach({
      provider,
      retriever: await retriever(),
      seller: ACME_TRUST,
      request: "r",
      candidate,
      research,
    });
    expect(result.email.body).toBe(good.body);
  });

  it("flags the email for a human when the last allowed draft still fails", async () => {
    const bad = JSON.stringify({ ...good, body: good.body.replace("?", ".") });
    const provider = createFakeProvider([bad, bad]);
    const result = await writeOutreach({
      provider,
      retriever: await retriever(),
      seller: ACME_TRUST,
      request: "r",
      candidate,
      research,
      maxDrafts: 2,
    });
    expect(result.status).toBe("flagged");
    expect(result.rounds).toHaveLength(2);
    expect(result.rounds.every((r) => r.issues[0]?.rule === "no_question")).toBe(true);
  });
});
