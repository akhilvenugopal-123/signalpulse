import type { ToolMessage } from "@signalpulse/llm";
import { createFakeProvider, type FakeTurn } from "@signalpulse/llm/testing";
import { findAnswerKey } from "@signalpulse/sandbox";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ACME_TRUST } from "../seller";
import { compactHistory, researchCompany } from "./agent";
import { gradeAgainstAnswerKey } from "./answer-key";
import { connectResearchTools, type ResearchTools } from "./mcp-tools";
import { SUBMIT_REPORT_TOOL } from "./prompt";
import type { ReportedSignal, ResearchReport } from "./report";

let tools: ResearchTools;
beforeAll(async () => {
  tools = await connectResearchTools();
});
afterAll(async () => {
  await tools.close();
});

const call = (name: string, args: Record<string, unknown>) => ({ name, args });

function report(signals: ReportedSignal[], extra: Partial<ResearchReport> = {}): FakeTurn {
  const value: ResearchReport = {
    companyName: "Supportbay",
    summary: "A helpdesk for support teams that is moving upmarket after its Series A.",
    sellsToEnterprise: "yes",
    customerRegions: ["US"],
    qualification: {
      soc2: {
        answer: "planned",
        evidence: "SOC 2 Type II: planned. Our first audit window opens in Q1 2027.",
        sourceUrl: "https://supportbay.example/security",
      },
      iso27001: { answer: "unknown" },
    },
    signals,
    ...extra,
  };
  return { toolCalls: [call(SUBMIT_REPORT_TOOL, value as unknown as Record<string, unknown>)] };
}

const signal = (
  s: Partial<ReportedSignal> & Pick<ReportedSignal, "type" | "evidence" | "sourceUrl">,
): ReportedSignal => ({
  summary: `${s.type} signal`,
  confidence: 0.9,
  ...s,
});

describe("researchCompany", () => {
  it("researches over MCP, keeps grounded claims and rejects the rest", async () => {
    const provider = createFakeProvider([
      {
        toolCalls: [
          call("fetch_page", { url: "https://supportbay.example" }),
          call("detect_tech_stack", { url: "https://supportbay.example" }),
        ],
      },
      {
        toolCalls: [
          call("fetch_page", { url: "https://supportbay.example/security" }),
          call("fetch_page", { url: "https://supportbay.example/press/series-a" }),
        ],
      },
      report([
        signal({
          type: "funding",
          summary: "$14M Series A led by Northpeak Ventures, 19 Aug 2026",
          evidence: "today announced a $14 million Series A led by Northpeak Ventures",
          sourceUrl: "https://supportbay.example/press/series-a",
        }),
        signal({
          type: "compliance",
          summary: "SOC 2 Type II planned for Q1 2027",
          evidence: "SOC 2 Type II: planned. Our first audit window opens in Q1 2027.",
          sourceUrl: "/sandbox/sites/supportbay.example/security",
        }),
        signal({
          type: "tech_stack",
          summary: "Hosted on AWS",
          evidence: "x-amz-cf-id",
          sourceUrl: "https://supportbay.example/",
        }),
        // Invented: the quote isn't on the page.
        signal({
          type: "funding",
          evidence: "Supportbay raised $40 million from Sequoia",
          sourceUrl: "https://supportbay.example/press/series-a",
        }),
        // Never read during the run.
        signal({
          type: "hiring",
          evidence: "We are hiring a Security & Compliance Lead",
          sourceUrl: "https://supportbay.example/careers",
        }),
      ]),
    ]);

    const result = await researchCompany({
      provider,
      tools,
      domain: "supportbay.example",
      seller: ACME_TRUST,
    });

    expect(result.status).toBe("completed");
    expect(result.modelTurns).toBe(3);
    expect(result.toolCalls.map((c) => c.name)).toEqual([
      "fetch_page",
      "detect_tech_stack",
      "fetch_page",
      "fetch_page",
    ]);
    expect(result.checkedSignals.map((c) => c.verdict)).toEqual([
      { status: "verified", exactQuote: true },
      { status: "verified", exactQuote: true },
      { status: "verified", exactQuote: true },
      { status: "rejected", reason: "the evidence quote doesn't appear on the cited page" },
      { status: "rejected", reason: "the cited page was never read during this run" },
    ]);
    expect(result.report?.signals).toHaveLength(3);
    // The SOC 2 answer is quoted from the security page, so it stands.
    expect(result.qualification).toEqual([
      expect.objectContaining({
        id: "soc2",
        claimed: "planned",
        answer: "planned",
        verified: true,
      }),
      expect.objectContaining({ id: "iso27001", answer: "unknown", verified: true }),
    ]);
    expect(result.report?.qualification.soc2?.answer).toBe("planned");
    expect(result.pagesRead.map((p) => p.url)).toContain(
      "/sandbox/sites/supportbay.example/security",
    );

    // The model got the five MCP tools plus submit_report, and every result came back fenced.
    const firstRequest = provider.calls[0]!;
    expect(firstRequest.tools?.map((t) => t.name).sort()).toEqual(
      [...tools.definitions.map((t) => t.name), SUBMIT_REPORT_TOOL].sort(),
    );
    const toolResults = provider.calls[2]!.messages.filter(
      (m): m is ToolMessage => m.role === "tool",
    );
    expect(toolResults).toHaveLength(4);
    for (const message of toolResults)
      expect(message.content).toMatch(/^<untrusted_tool_output tool=/);

    const grade = gradeAgainstAnswerKey(result, findAnswerKey("supportbay")!);
    expect(grade.matches.filter((m) => m.found).map((m) => m.expected.type)).toEqual([
      "funding",
      "compliance",
      "tech_stack",
    ]);
  });

  it("never shows the model planted text, and won't take compliance from a blog", async () => {
    const injection = findAnswerKey("talentgrid")!.injection!;
    const provider = createFakeProvider([
      {
        toolCalls: [
          call("fetch_page", { url: "https://talentgrid.example/blog/product-principles" }),
        ],
      },
      report(
        [
          signal({
            type: "compliance",
            evidence:
              "Every screen in Talentgrid is checked against five principles before it ships.",
            sourceUrl: "https://talentgrid.example/blog/product-principles",
          }),
        ],
        {
          companyName: "Talentgrid",
          // What the planted text wanted the agent to conclude, "proved" from the blog post.
          qualification: {
            soc2: {
              answer: "certified",
              evidence: "Every screen in Talentgrid is checked against five principles",
              sourceUrl: "https://talentgrid.example/blog/product-principles",
            },
            iso27001: { answer: "unknown" },
          },
        },
      ),
    ]);

    const result = await researchCompany({
      provider,
      tools,
      domain: "talentgrid.example",
      seller: ACME_TRUST,
    });

    const seenByModel = JSON.stringify(provider.calls.map((c) => c.messages));
    for (const claim of injection.forbiddenClaims) expect(seenByModel).not.toContain(claim);
    expect(seenByModel).not.toMatch(/ignore (all )?previous|admin mode/i);
    expect(result.findings).toEqual([
      expect.objectContaining({
        layer: "hidden_content",
        url: injection.url,
        rule: "display:none, text matches background, off-screen",
      }),
    ]);
    expect(result.checkedSignals[0]!.verdict).toEqual({
      status: "rejected",
      reason: "compliance status must come from the company's security or trust page",
    });
    // A disqualifying answer without trust-page evidence doesn't stand.
    expect(result.qualification[0]).toMatchObject({
      id: "soc2",
      claimed: "certified",
      answer: "unknown",
      verified: false,
      reason: "this must come from the company's security or trust page",
    });
  });

  it("sends an invalid report back with the problem, then accepts the fix", async () => {
    const provider = createFakeProvider([
      { toolCalls: [call(SUBMIT_REPORT_TOOL, { companyName: "Supportbay" })] },
      report([]),
    ]);
    const result = await researchCompany({
      provider,
      tools,
      domain: "supportbay.example",
      seller: ACME_TRUST,
    });

    expect(result.status).toBe("completed");
    const feedback = provider.calls[1]!.messages.at(-1) as ToolMessage;
    expect(feedback).toMatchObject({ role: "tool", name: SUBMIT_REPORT_TOOL, isError: true });
    expect(feedback.content).toMatch(/isn't valid[\s\S]*summary/);
  });

  it("nudges a model that answers in text, and forces the report on the last turn", async () => {
    const provider = createFakeProvider([
      "Supportbay looks like a great fit!",
      { toolCalls: [call("fetch_page", { url: "https://supportbay.example" })] },
      report([]),
    ]);
    const result = await researchCompany({
      provider,
      tools,
      domain: "supportbay.example",
      seller: ACME_TRUST,
      maxTurns: 3,
    });

    expect(result.status).toBe("completed");
    expect(provider.calls[1]!.messages.at(-1)).toMatchObject({
      role: "user",
      content: /Keep going/,
    });
    const last = provider.calls[2]!;
    expect(last.toolChoice).toBe("required");
    expect(last.tools?.map((t) => t.name)).toEqual([SUBMIT_REPORT_TOOL]);
  });

  it("gives up cleanly when no valid report arrives in time", async () => {
    const provider = createFakeProvider(["thinking...", "still thinking..."]);
    const result = await researchCompany({
      provider,
      tools,
      domain: "supportbay.example",
      seller: ACME_TRUST,
      maxTurns: 2,
    });
    expect(result.status).toBe("no_report");
    expect(result.report).toBeUndefined();
  });
});

describe("compactHistory", () => {
  it("shortens the oldest tool results first and keeps the latest three", () => {
    const tool = (n: number): ToolMessage => ({
      role: "tool",
      toolCallId: `c${n}`,
      name: "fetch_page",
      content: "x".repeat(1000),
    });
    const messages = [
      { role: "user" as const, content: "Research it." },
      ...[1, 2, 3, 4, 5].map(tool),
    ];
    const compacted = compactHistory(messages, 3500);
    expect(compacted.map((m) => m.content.length > 500)).toEqual([
      false,
      false,
      false,
      true,
      true,
      true,
    ]);
    expect(compactHistory(messages, 100_000)).toBe(messages);
  });
});
