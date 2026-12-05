import { MemorySaver } from "@langchain/langgraph";
import { createFakeEmbedder, createFakeProvider } from "@signalpulse/llm/testing";
import {
  caseStudies,
  DEMO_ICP,
  DEMO_SELLER,
  findContact,
  SANDBOX_AS_OF,
} from "@signalpulse/sandbox";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  acceptablePreferences,
  createInMemoryPreferenceStore,
  type ReviewFeedback,
} from "../memory/preferences";
import {
  createMailpitMailer,
  fillMergeFields,
  sandboxOnly,
  type Mailer,
  type OutgoingEmail,
} from "../outreach/mailer";
import { createCaseStudyRetriever } from "../rag/retriever";
import { createMemoryStore } from "../rag/store";
import { connectResearchTools, type ResearchTools } from "../research/mcp-tools";
import { ACME_TRUST } from "../seller";
import { complianceAgent } from "./compliance";
import {
  loadCampaign,
  resumeCampaign,
  runCampaign,
  type CampaignOptions,
  type CampaignStep,
} from "./pipeline";
import { acceptedDecisions } from "./review";
import { scriptedModel } from "./scripted";

function recordingMailer(): Mailer & { sent: OutgoingEmail[] } {
  const sent: OutgoingEmail[] = [];
  return {
    sent,
    async send(email) {
      sent.push(email);
      return { messageId: `msg-${sent.length}` };
    },
  };
}

describe("mailer", () => {
  const email: OutgoingEmail = {
    from: { name: "Priya Sharma", email: "priya@acmetrust.example" },
    to: { name: "Meera Iyer", email: "meera.iyer@supportbay.example" },
    subject: "SOC 2 for Supportbay",
    text: "Hi Meera,",
    headers: { "X-SignalPulse-Lead": "supportbay.example" },
  };

  it("sends through Mailpit's HTTP API and returns its message id", async () => {
    const calls: [string, RequestInit][] = [];
    const fetchImpl = (async (url: string, init: RequestInit) => {
      calls.push([url, init]);
      return Response.json({ ID: "abc123" });
    }) as unknown as typeof fetch;
    const mailer = createMailpitMailer("http://localhost:8025", fetchImpl);
    await expect(mailer.send(email)).resolves.toEqual({ messageId: "abc123" });
    expect(calls[0]![0]).toBe("http://localhost:8025/api/v1/send");
    expect(JSON.parse(calls[0]![1].body as string)).toEqual({
      From: { Email: "priya@acmetrust.example", Name: "Priya Sharma" },
      To: [{ Email: "meera.iyer@supportbay.example", Name: "Meera Iyer" }],
      Subject: "SOC 2 for Supportbay",
      Text: "Hi Meera,",
      Headers: { "X-SignalPulse-Lead": "supportbay.example" },
    });
  });

  it("reports a Mailpit error", async () => {
    const fetchImpl = (async () =>
      new Response("bad request", { status: 400 })) as unknown as typeof fetch;
    await expect(createMailpitMailer("http://mp", fetchImpl).send(email)).rejects.toThrow(
      "Mailpit answered 400: bad request",
    );
  });

  it("refuses real addresses in sandbox mode", async () => {
    const inner = recordingMailer();
    const mailer = sandboxOnly(inner);
    await expect(
      // example.com is reserved too, but it isn't one of the sandbox's .example domains.
      mailer.send({ ...email, to: { name: "Someone", email: "someone@example.com" } }),
    ).rejects.toThrow("only sends to .example addresses");
    await expect(mailer.send(email)).resolves.toEqual({ messageId: "msg-1" });
    expect(inner.sent).toHaveLength(1);
  });

  it("fills merge fields, and refuses to send one it can't fill", () => {
    expect(
      fillMergeFields("Hi {{first_name}},\n\n{{ sender_name }}", {
        first_name: "Meera",
        sender_name: "Priya Sharma",
      }),
    ).toBe("Hi Meera,\n\nPriya Sharma");
    expect(() => fillMergeFields("Hi {{first_name}}, {{company}}", { first_name: "M" })).toThrow(
      "No value for {{company}}",
    );
  });
});

describe("preference guard", () => {
  const feedback: ReviewFeedback[] = [
    {
      domain: "supportbay.example",
      companyName: "Supportbay",
      kind: "edited",
      draft: { subject: "a", body: "b" },
      sent: { subject: "c", body: "d" },
    },
  ];

  it("keeps general rules and drops company-specific, repeated or oversized ones", () => {
    expect(
      acceptablePreferences(
        [
          "Keep subject lines under 6 words.",
          "Mention Supportbay's Enterprise launch first.",
          "keep subject lines under 6 words",
          "Don't mention audit dates.",
          "x".repeat(300),
          "Ask for a 15-minute call instead of 20.",
        ],
        ["Don't mention audit dates"],
        feedback,
      ),
    ).toEqual(["Keep subject lines under 6 words.", "Ask for a 15-minute call instead of 20."]);
  });

  it("keeps only decisions about drafts that were asked about", () => {
    const request = {
      drafts: [
        {
          domain: "a.example",
          companyName: "A",
          status: "ready" as const,
          subject: "s",
          body: "b",
          to: null,
        },
      ],
    };
    expect(
      acceptedDecisions(
        {
          "a.example": { action: "approve", subject: "  New subject ", body: "" },
          "b.example": { action: "approve" },
        },
        request,
      ),
    ).toEqual({ "a.example": { action: "approve", subject: "New subject" } });
    expect(acceptedDecisions({ "a.example": { action: "send it" } }, request)).toEqual({});
  });
});

// ---------------------------------------------------------------------------------------------

let tools: ResearchTools;
beforeAll(async () => {
  tools = await connectResearchTools();
});
afterAll(async () => {
  await tools.close();
});

async function reviewedCampaign(lessons: string[], preferences?: string[]) {
  const model = scriptedModel("none", lessons);
  const provider = createFakeProvider(Array.from({ length: 50 }, () => model));
  const embedder = createFakeEmbedder();
  const retriever = createCaseStudyRetriever({
    store: await createMemoryStore(caseStudies, embedder),
    embedder,
  });
  const mailer = recordingMailer();
  const store = createInMemoryPreferenceStore();
  const options: CampaignOptions = {
    provider,
    tools,
    compliance: complianceAgent(),
    seller: ACME_TRUST,
    asOf: SANDBOX_AS_OF,
    concurrency: 4,
    outreach: { retriever, preferences },
    review: {
      contactFor: findContact,
      sender: DEMO_SELLER.rep,
      mailer,
      preferences: store,
    },
    checkpointer: new MemorySaver(),
  };
  return { options, mailer, store, provider };
}

describe("human review (LangGraph interrupt)", () => {
  it("pauses before sending, then sends what the rep approved and learns from their edit", async () => {
    const { options, mailer, store } = await reviewedCampaign([
      "Keep subject lines under 6 words.",
      "Mention Supportbay's launch first.",
    ]);

    const paused = await runCampaign(DEMO_ICP.query, options);
    expect(paused.status).toBe("awaiting_approval");
    expect(paused.threadId).toBeTruthy();
    expect(paused.approval?.drafts.map((d) => [d.domain, d.to?.email])).toEqual([
      ["supportbay.example", "meera.iyer@supportbay.example"],
      ["talentgrid.example", "arjun@talentgrid.example"],
    ]);
    // Nothing leaves before the rep decides.
    expect(mailer.sent).toEqual([]);

    // The checkpointer kept the paused run.
    const saved = await loadCampaign(paused.threadId!, options);
    expect(saved?.status).toBe("awaiting_approval");
    expect(Object.keys(saved!.outreach)).toEqual(["supportbay.example", "talentgrid.example"]);

    const steps: CampaignStep[] = [];
    const done = await resumeCampaign(
      paused.threadId!,
      {
        "supportbay.example": { action: "approve", subject: "SOC 2, sooner" },
        "talentgrid.example": { action: "reject", reason: "Too long; keep it to two lines" },
      },
      options,
      (step) => steps.push(step),
    );

    expect(steps.map((s) => s.node)).toEqual(["approval", "sender", "learner"]);
    expect(done).toMatchObject({ status: "completed", resumed: true });
    expect(done.delivery).toMatchObject({
      "supportbay.example": { status: "sent", edited: true, messageId: "msg-1" },
      "talentgrid.example": { status: "rejected", reason: "Too long; keep it to two lines" },
    });
    expect(mailer.sent).toHaveLength(1);
    const sent = mailer.sent[0]!;
    expect(sent).toMatchObject({
      to: { email: "meera.iyer@supportbay.example" },
      from: { email: "priya@acmetrust.example" },
      subject: "SOC 2, sooner",
      headers: { "X-SignalPulse-Lead": "supportbay.example" },
    });
    expect(sent.text).toMatch(/^Hi Meera,/);
    expect(sent.text).toMatch(/Priya Sharma$/);
    expect(sent.text).not.toContain("{{");

    // Memory: the general lesson is kept, the one about Supportbay isn't.
    expect(done.learned?.map((l) => l.content)).toEqual(["Keep subject lines under 6 words."]);
    expect((await store.recall(ACME_TRUST.id)).map((p) => p.content)).toEqual([
      "Keep subject lines under 6 words.",
    ]);

    // The thread is finished: it can't be resumed twice (no double sends).
    await expect(resumeCampaign(paused.threadId!, {}, options)).rejects.toThrow(
      "isn't waiting for a review",
    );
  });

  it("asks the compliance agent again before sending, so an opt-out after the draft holds", async () => {
    const { options, mailer } = await reviewedCampaign([]);
    const optedOut = new Set<string>();
    options.compliance = complianceAgent({
      source: {
        lookup: async (domain) =>
          optedOut.has(domain) ? { domain, status: "do_not_contact" } : null,
      },
    });
    const paused = await runCampaign(DEMO_ICP.query, options);
    expect(paused.approval?.drafts).toHaveLength(2);

    // While the drafts wait for the rep, Supportbay asks not to be contacted.
    optedOut.add("supportbay.example");
    const done = await resumeCampaign(
      paused.threadId!,
      {
        "supportbay.example": { action: "approve" },
        "talentgrid.example": { action: "approve" },
      },
      options,
    );
    expect(done.delivery).toMatchObject({
      "supportbay.example": {
        status: "skipped",
        reason: "Blocked by the compliance agent: On the do-not-contact list",
      },
      "talentgrid.example": { status: "sent" },
    });
    expect(mailer.sent.map((m) => m.to.email)).toEqual(["arjun@talentgrid.example"]);
  });

  it("sends nothing when the compliance agent can't be reached at send time", async () => {
    const { options, mailer } = await reviewedCampaign([]);
    const paused = await runCampaign(DEMO_ICP.query, options);
    const down = { ...options, compliance: complianceAgent({ url: "http://127.0.0.1:9/a2a" }) };
    const done = await resumeCampaign(
      paused.threadId!,
      { "supportbay.example": { action: "approve" } },
      down,
    );
    expect(done.delivery?.["supportbay.example"]).toMatchObject({
      status: "skipped",
      reason: expect.stringMatching(/^Not sent: the compliance check failed/),
    });
    expect(mailer.sent).toEqual([]);
  });

  it("gives the copywriter and the critic the rep's preferences", async () => {
    const { options, provider } = await reviewedCampaign([], ["Keep subject lines under 6 words."]);
    await runCampaign(DEMO_ICP.query, options);
    const systems = provider.calls.map((c) => c.system ?? "");
    const copywriter = systems.find((s) => s.startsWith("You write cold emails"))!;
    const critic = systems.find((s) => s.startsWith("You review cold sales emails"))!;
    expect(copywriter).toContain("The rep's preferences");
    expect(copywriter).toContain("- Keep subject lines under 6 words.");
    expect(critic).toContain("never mark a draft down for following them");
  });

  it("needs a checkpointer to pause", async () => {
    const { options } = await reviewedCampaign([]);
    await expect(
      runCampaign(DEMO_ICP.query, { ...options, checkpointer: undefined }),
    ).rejects.toThrow("needs a checkpointer");
  });
});
