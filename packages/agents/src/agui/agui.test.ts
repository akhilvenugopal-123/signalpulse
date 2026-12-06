import { EventType, type Event as AguiEvent } from "@ag-ui/core";
import { MemorySaver } from "@langchain/langgraph";
import { EventSchema } from "@ag-ui/core/schemas";
import { LLMError } from "@signalpulse/llm";
import { createFakeEmbedder, createFakeProvider } from "@signalpulse/llm/testing";
import {
  caseStudies,
  DEMO_ICP,
  DEMO_SELLER,
  findContact,
  SANDBOX_AS_OF,
} from "@signalpulse/sandbox";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { complianceAgent } from "../campaign/compliance";
import type { CampaignResult } from "../campaign/pipeline";
import { scriptedModel } from "../campaign/scripted";
import { createInMemoryPreferenceStore } from "../memory/preferences";
import type { Mailer, OutgoingEmail } from "../outreach/mailer";
import { createCaseStudyRetriever } from "../rag/retriever";
import { createMemoryStore } from "../rag/store";
import { connectResearchTools, type ResearchTools } from "../research/mcp-tools";
import { ACME_TRUST } from "../seller";
import { decisionsFromResume, streamCampaign, type CampaignStreamOptions } from "./campaign-stream";
import { IDLE_RUN, reduceRun, resumeEntries, type RunState } from "./client";
import { applyPatch, pointer } from "./patch";
import { encodeSse, readSse, SSE_HEARTBEAT, sseStream } from "./sse";

describe("applyPatch", () => {
  const doc = { leads: { "a.example": { stage: "queued", tags: ["x"] } }, other: { n: 1 } };

  it("adds, replaces and removes without touching the original", () => {
    const next = applyPatch(doc, [
      { op: "replace", path: "/leads/a.example/stage", value: "researching" },
      { op: "add", path: "/leads/a.example/tags/-", value: "y" },
      { op: "add", path: "/leads/a.example/tags/0", value: "w" },
      { op: "remove", path: "/leads/a.example/tags/1" },
      { op: "add", path: "/status", value: "running" },
    ]);
    expect(next).toEqual({
      leads: { "a.example": { stage: "researching", tags: ["w", "y"] } },
      other: { n: 1 },
      status: "running",
    });
    expect(doc.leads["a.example"]).toEqual({ stage: "queued", tags: ["x"] });
    // Untouched branches are shared, so React only re-renders what changed.
    expect(next.other).toBe(doc.other);
  });

  it("escapes ~ and / in pointers", () => {
    expect(pointer("leads", "a/b~c", 0)).toBe("/leads/a~1b~0c/0");
    expect(applyPatch({}, [{ op: "add", path: pointer("a/b~c"), value: 1 }])).toEqual({
      "a/b~c": 1,
    });
  });

  it.each([
    [{ op: "replace", path: "/missing", value: 1 }, /nothing at/],
    [{ op: "remove", path: "/leads/b.example" }, /nothing at/],
    [{ op: "add", path: "/leads/a.example/tags/5", value: 1 }, /nothing at/],
    [{ op: "add", path: "/__proto__/polluted", value: 1 }, /not allowed/],
    [{ op: "move", from: "/other", path: "/moved" }, /isn't supported/],
  ] as const)("rejects %o", (op, message) => {
    expect(() => applyPatch(doc, [op])).toThrow(message);
  });
});

describe("run clock", () => {
  it("times the run by the browser's clock, whatever the server's says", () => {
    // A server clock 3 minutes ahead of the browser used to show "Running · -3:-17".
    const before = Date.now();
    const state = reduceRun(IDLE_RUN, {
      type: EventType.RUN_STARTED,
      threadId: "t",
      runId: "r",
      timestamp: before + 180_000,
    } as AguiEvent);
    expect(state.startedAt).toBeGreaterThanOrEqual(before);
    expect(state.startedAt).toBeLessThanOrEqual(Date.now());
  });
});

describe("SSE transport", () => {
  const events = [
    { type: "RUN_STARTED", threadId: "t", runId: "r" },
    { type: "TEXT_MESSAGE_CONTENT", messageId: "m", delta: "Found 5 companies · line\nbreak" },
    { type: "RUN_FINISHED", threadId: "t", runId: "r" },
  ];

  function chunked(text: string, size: number): ReadableStream<Uint8Array> {
    const bytes = new TextEncoder().encode(text);
    return new ReadableStream({
      start(controller) {
        for (let i = 0; i < bytes.length; i += size) controller.enqueue(bytes.slice(i, i + size));
        controller.close();
      },
    });
  }

  it.each([1, 7, 1000])(
    "reads events back from %i-byte chunks, skipping heartbeats",
    async (size) => {
      const wire = events.map(encodeSse).join(SSE_HEARTBEAT).replace(/\n\n$/, "\r\n\r\n");
      const read = [];
      for await (const event of readSse(chunked(wire, size))) read.push(event);
      expect(read).toEqual(events);
    },
  );

  it("sends heartbeats while waiting, and stops the source when the reader leaves", async () => {
    let stopped = false;
    async function* slow() {
      try {
        yield events[0];
        await new Promise((resolve) => setTimeout(resolve, 80));
        yield events[1];
        await new Promise((resolve) => setTimeout(resolve, 10_000));
      } finally {
        stopped = true;
      }
    }
    const reader = sseStream(slow(), 10).getReader();
    const decoder = new TextDecoder();
    let wire = "";
    while (!wire.includes("TEXT_MESSAGE_CONTENT")) {
      wire += decoder.decode((await reader.read()).value);
    }
    expect(wire).toContain(SSE_HEARTBEAT);
    await reader.cancel();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(stopped).toBe(true);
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

async function collect(stream: AsyncIterable<AguiEvent>): Promise<AguiEvent[]> {
  const events: AguiEvent[] = [];
  for await (const event of stream) events.push(event);
  return events;
}

/** What a browser ends up with: every event through SSE and the reducer. */
async function replayInBrowser(events: AguiEvent[], from: RunState = IDLE_RUN): Promise<RunState> {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const e of events) controller.enqueue(new TextEncoder().encode(encodeSse(e)));
      controller.close();
    },
  });
  let state = from;
  for await (const event of readSse(body)) state = reduceRun(state, event as AguiEvent);
  return state;
}

/** The protocol's ordering rules for the events this stream sends. */
function checkOrdering(events: AguiEvent[]): void {
  expect(events[0]!.type).toBe(EventType.RUN_STARTED);
  expect(events[1]!.type).toBe(EventType.STATE_SNAPSHOT);
  const last = events.at(-1)!.type;
  expect([EventType.RUN_FINISHED, EventType.RUN_ERROR]).toContain(last);
  expect(
    events.filter((e) => e.type === EventType.RUN_FINISHED || e.type === EventType.RUN_ERROR),
  ).toHaveLength(1);

  const open = { steps: new Set<string>(), agents: new Set<string>(), tools: new Set<string>() };
  const finished = { agents: new Set<string>(), tools: new Set<string>() };
  events.forEach((event, i) => {
    switch (event.type) {
      case EventType.STEP_STARTED:
        open.steps.add(event.stepName);
        break;
      case EventType.STEP_FINISHED:
        expect(open.steps.delete(event.stepName), event.stepName).toBe(true);
        break;
      case EventType.SUBAGENT_STARTED:
        expect(open.agents.has(event.subagentRunId)).toBe(false);
        open.agents.add(event.subagentRunId);
        break;
      case EventType.SUBAGENT_FINISHED:
      case EventType.SUBAGENT_ERROR:
        expect(open.agents.delete(event.subagentRunId), event.subagentRunId).toBe(true);
        finished.agents.add(event.subagentRunId);
        break;
      case EventType.TOOL_CALL_START:
        // A subagent's tool calls happen while it runs.
        if (event.subagentRunId) expect(open.agents.has(event.subagentRunId)).toBe(true);
        expect(events[i + 1]).toMatchObject({
          type: "TOOL_CALL_ARGS",
          toolCallId: event.toolCallId,
        });
        expect(events[i + 2]).toMatchObject({
          type: "TOOL_CALL_END",
          toolCallId: event.toolCallId,
        });
        open.tools.add(event.toolCallId);
        break;
      case EventType.TOOL_CALL_RESULT:
        expect(open.tools.delete(event.toolCallId), event.toolCallId).toBe(true);
        break;
      case EventType.TEXT_MESSAGE_START:
        expect(events[i + 1]).toMatchObject({
          type: "TEXT_MESSAGE_CONTENT",
          messageId: event.messageId,
        });
        expect(events[i + 2]).toMatchObject({
          type: "TEXT_MESSAGE_END",
          messageId: event.messageId,
        });
        break;
    }
  });
  if (last === EventType.RUN_FINISHED) {
    expect([...open.steps, ...open.agents, ...open.tools]).toEqual([]);
  }
}

/** A scripted provider: one model shared by every reply, so it remembers each agent's turn. */
function scripted(failFirst = "none", replies = 40) {
  const model = scriptedModel(failFirst);
  return createFakeProvider(Array.from({ length: replies }, () => model));
}

function options(overrides: Partial<CampaignStreamOptions> = {}): CampaignStreamOptions {
  return {
    threadId: "thread-1",
    runId: "run-1",
    request: DEMO_ICP.query,
    campaign: {
      provider: scripted(),
      tools,
      compliance: complianceAgent(),
      seller: ACME_TRUST,
      asOf: SANDBOX_AS_OF,
      concurrency: 4,
    },
    ...overrides,
  };
}

describe("streamCampaign", () => {
  it("streams a whole run as valid AG-UI events that rebuild the lead cards in the browser", async () => {
    const embedder = createFakeEmbedder();
    const retriever = createCaseStudyRetriever({
      store: await createMemoryStore(caseStudies, embedder),
      embedder,
    });
    let saved: CampaignResult | undefined;
    const base = options();
    const events = await collect(
      streamCampaign({
        ...base,
        campaign: { ...base.campaign, outreach: { retriever } },
        save: async (result) => {
          saved = result;
          return "campaign-42";
        },
      }),
    );

    // Every event is valid against the official AG-UI schema, and ordered by its rules.
    for (const event of events) expect(EventSchema.safeParse(event).error).toBeUndefined();
    checkOrdering(events);
    expect(events.every((e) => typeof e.timestamp === "number")).toBe(true);

    const count = (type: EventType, name?: string) =>
      events.filter((e) => e.type === type && (!name || ("name" in e && e.name === name))).length;
    expect(count(EventType.SUBAGENT_STARTED, "researcher")).toBe(4);
    expect(count(EventType.SUBAGENT_STARTED, "copywriter")).toBe(2);
    expect(events.filter((e) => e.type === EventType.STEP_STARTED).map((e) => e.stepName)).toEqual([
      "icp_parser",
      "prospector",
      "scorer",
    ]);
    const toolNames = events.flatMap((e) =>
      e.type === EventType.TOOL_CALL_START ? [e.toolCallName] : [],
    );
    expect(toolNames.filter((n) => n === "fetch_page")).toHaveLength(4);
    expect(toolNames).toContain("search_companies");
    expect(toolNames.filter((n) => n === "search_case_studies")).toHaveLength(2);

    const finished = events.at(-1)!;
    expect(finished).toMatchObject({
      type: EventType.RUN_FINISHED,
      outcome: { type: "success" },
      result: {
        campaignId: "campaign-42",
        emails: { "supportbay.example": "ready", "talentgrid.example": "ready" },
      },
    });
    expect(saved?.leads).toHaveLength(4);

    // The browser, reading the same bytes, ends up with the full board.
    const browser = await replayInBrowser(events);
    expect(browser.status).toBe("done");
    const view = browser.view!;
    expect(view.status).toBe("done");
    expect(view.icp).toContain("skip CRM accounts");
    expect(view.order).toEqual([
      "supportbay.example",
      "talentgrid.example",
      "tallyverse.example",
      "stockpilot.example",
      "ledgerkite.example",
    ]);
    expect(Object.values(view.leads).map((l) => [l.domain, l.stage])).toEqual(
      expect.arrayContaining([
        ["supportbay.example", "qualified"],
        ["tallyverse.example", "disqualified"],
        ["ledgerkite.example", "skipped"],
      ]),
    );
    const supportbay = view.leads["supportbay.example"]!;
    expect(supportbay).toMatchObject({
      funding: "Series A · $14M · 2026-08-19",
      toolCalls: 1,
      pagesRead: 1,
      qualification: [
        { id: "soc2", label: "SOC 2", answer: "planned", verified: true, rulesOut: false },
        { id: "iso27001", label: "ISO 27001", answer: "no", verified: true, rulesOut: false },
      ],
      email: {
        stage: "ready",
        drafts: 1,
        subject: "Supportbay and SOC 2",
        caseStudy: { slug: "deskhive-soc2-us-retail", customer: "Deskhive" },
        reviews: [{ draft: 1, passed: true, rules: [] }],
      },
    });
    expect(supportbay.activity).toBeUndefined();
    expect(view.leads["ledgerkite.example"]!.skippedReason).toMatch(/CRM/);
    expect(view.summary).toMatchObject({ qualified: 2, emailsReady: 2, campaignId: "campaign-42" });

    // The feed: the supervisor's messages, and each tool call in words.
    const messages = browser.feed.filter((f) => f.kind === "message").map((f) => f.text);
    expect(messages[1]).toMatch(/^Found 5 companies\. Skipping Ledgerkite: .*Researching 4/);
    expect(messages).toContainEqual(
      expect.stringContaining(
        "Tallyverse is out. Does the company already have a SOC 2 report? Verified answer: certified.",
      ),
    );
    expect(messages.at(-1)).toMatch(/2 qualified leads, 2 emails waiting for your approval\.$/);
    expect(browser.feed).toContainEqual(
      expect.objectContaining({
        kind: "tool",
        text: "Reading supportbay.example/security",
        agent: "researcher:supportbay.example:1",
        status: "done",
      }),
    );
    expect(browser.feed.filter((f) => f.status === "running")).toEqual([]);
  });

  it("shows a failed research attempt as a subagent error, then the retry", async () => {
    const base = options();
    const events = await collect(
      streamCampaign({
        ...base,
        campaign: {
          ...base.campaign,
          provider: scripted("stockpilot"),
        },
      }),
    );
    for (const event of events) expect(EventSchema.safeParse(event).error).toBeUndefined();
    checkOrdering(events);

    const stockpilot = events.filter(
      (e) => "subagentRunId" in e && e.subagentRunId?.startsWith("researcher:stockpilot"),
    );
    expect(stockpilot.map((e) => [e.type, "subagentRunId" in e && e.subagentRunId])).toEqual(
      expect.arrayContaining([
        [EventType.SUBAGENT_ERROR, "researcher:stockpilot.example:1"],
        [EventType.SUBAGENT_STARTED, "researcher:stockpilot.example:2"],
        [EventType.SUBAGENT_FINISHED, "researcher:stockpilot.example:2"],
      ]),
    );
    const browser = await replayInBrowser(events);
    expect(browser.feed.map((f) => f.text)).toContainEqual(
      expect.stringMatching(
        /^Research on Stockpilot failed \(Gemini rate limit hit\)\. Trying once more\.$/,
      ),
    );
    expect(browser.view!.leads["stockpilot.example"]).toMatchObject({ attempt: 2 });
    expect(browser.view!.leads["stockpilot.example"]!.error).toBeUndefined();
    // No emails were asked for, so the run ends at scoring.
    expect(
      events.some((e) => e.type === EventType.SUBAGENT_STARTED && e.name === "copywriter"),
    ).toBe(false);
  });

  it("ends with RUN_ERROR, and the provider's error kind, when the run fails", async () => {
    const base = options();
    const events = await collect(
      streamCampaign({
        ...base,
        campaign: {
          ...base.campaign,
          provider: createFakeProvider([new LLMError("quota_exhausted", "Daily quota used up")]),
        },
      }),
    );
    for (const event of events) expect(EventSchema.safeParse(event).error).toBeUndefined();
    checkOrdering(events);
    expect(events.at(-1)).toMatchObject({
      type: EventType.RUN_ERROR,
      code: "quota_exhausted",
      message: "Daily quota used up",
    });
    const browser = await replayInBrowser(events);
    expect(browser).toMatchObject({ status: "failed", error: "Daily quota used up" });
    expect(browser.view).toMatchObject({ status: "failed", error: "Daily quota used up" });
  });

  it("stops the run and finishes as cancelled when the client goes away", async () => {
    const stop = new AbortController();
    const events: AguiEvent[] = [];
    for await (const event of streamCampaign(options({ signal: stop.signal }))) {
      events.push(event);
      if (event.type === EventType.SUBAGENT_STARTED) stop.abort();
    }
    for (const event of events) expect(EventSchema.safeParse(event).error).toBeUndefined();
    expect(events.at(-1)).toMatchObject({
      type: EventType.RUN_FINISHED,
      outcome: { type: "cancelled" },
    });
    expect(events.some((e) => e.type === EventType.STEP_STARTED && e.stepName === "scorer")).toBe(
      false,
    );
  });
});

describe("human review over AG-UI", () => {
  async function reviewOptions() {
    const model = scriptedModel("none", ["Keep the email to two short paragraphs."]);
    const embedder = createFakeEmbedder();
    const retriever = createCaseStudyRetriever({
      store: await createMemoryStore(caseStudies, embedder),
      embedder,
    });
    const sent: OutgoingEmail[] = [];
    const mailer: Mailer = {
      async send(email) {
        sent.push(email);
        return { messageId: `msg-${sent.length}` };
      },
    };
    const base = options({ mailbox: "http://localhost:8025", memory: [] });
    const campaign = {
      ...base.campaign,
      provider: createFakeProvider(Array.from({ length: 50 }, () => model)),
      outreach: { retriever },
      review: {
        contactFor: findContact,
        sender: DEMO_SELLER.rep,
        mailer,
        preferences: createInMemoryPreferenceStore(),
      },
      checkpointer: new MemorySaver(),
    };
    return { base: { ...base, campaign }, sent };
  }

  it("pauses with one interrupt per email, then resumes on the same thread with the answers", async () => {
    const { base, sent } = await reviewOptions();

    const first = await collect(streamCampaign(base));
    for (const event of first) expect(EventSchema.safeParse(event).error).toBeUndefined();
    checkOrdering(first);
    const finished = first.at(-1)!;
    if (finished.type !== EventType.RUN_FINISHED || finished.outcome?.type !== "interrupt") {
      throw new Error("expected an interrupt outcome");
    }
    expect(
      finished.outcome.interrupts.map((i) => [i.id, i.reason, i.message, i.metadata?.domain]),
    ).toEqual([
      [
        "approve:supportbay.example",
        "email_approval",
        "Send this email to Meera Iyer, CTO at Supportbay?",
        "supportbay.example",
      ],
      [
        "approve:talentgrid.example",
        "email_approval",
        "Send this email to Arjun Malhotra, Co-founder and CTO at Talentgrid?",
        "talentgrid.example",
      ],
    ]);
    expect(finished.outcome.interrupts[0]!.responseSchema).toMatchObject({ type: "object" });
    expect(sent).toEqual([]);

    const paused = await replayInBrowser(first);
    expect(paused.status).toBe("awaiting_approval");
    expect(paused.interrupts).toHaveLength(2);
    expect(paused.view!.status).toBe("awaiting_approval");
    expect(paused.view!.leads["supportbay.example"]!.email!.approval).toEqual({
      status: "pending",
      to: { name: "Meera Iyer", title: "CTO", email: "meera.iyer@supportbay.example" },
      interruptId: "approve:supportbay.example",
    });

    // The browser answers each interrupt in a new run on the same thread.
    const draft = paused.view!.leads["supportbay.example"]!.email!.body!;
    const editedBody = `${draft.split("\n\n").slice(0, 2).join("\n\n")}\n\n{{sender_name}}`;
    const resume = resumeEntries({
      "approve:supportbay.example": { action: "approve", body: editedBody },
      "approve:talentgrid.example": { action: "reject", reason: "Too long" },
    });
    const second = await collect(
      streamCampaign({
        ...base,
        runId: "run-2",
        request: undefined,
        resume: decisionsFromResume(resume),
      }),
    );
    for (const event of second) expect(EventSchema.safeParse(event).error).toBeUndefined();
    checkOrdering(second);
    expect(second.at(-1)).toMatchObject({
      type: EventType.RUN_FINISHED,
      outcome: { type: "success" },
    });
    // The resumed run starts from the saved board, not an empty one.
    const snapshot = second[1]!;
    if (snapshot.type !== EventType.STATE_SNAPSHOT) throw new Error("expected a snapshot");
    expect(Object.keys((snapshot.snapshot as { leads: object }).leads)).toHaveLength(5);
    // The compliance agent is asked again (over A2A) right before the email goes out.
    expect(
      second.flatMap((e) => (e.type === EventType.TOOL_CALL_START ? [e.toolCallName] : [])),
    ).toEqual(["compliance_agent", "send_email"]);
    expect(sent.map((e) => e.to.email)).toEqual(["meera.iyer@supportbay.example"]);

    const done = await replayInBrowser(second, paused);
    expect(done.status).toBe("done");
    const view = done.view!;
    expect(view.leads["supportbay.example"]!.email!.approval).toMatchObject({
      status: "sent",
      edited: true,
      messageId: "msg-1",
      to: { email: "meera.iyer@supportbay.example" },
    });
    expect(view.leads["talentgrid.example"]!.email!.approval).toMatchObject({
      status: "rejected",
      reason: "Too long",
    });
    expect(view.memory?.learned?.map((m) => m.content)).toEqual([
      "Keep the email to two short paragraphs.",
    ]);
    expect(view.summary).toMatchObject({ emailsSent: 1, emailsRejected: 1 });
    expect(view.mailbox).toBe("http://localhost:8025");
    // One feed across both runs: the research, the pause, then the sending.
    const messages = done.feed.filter((f) => f.kind === "message").map((f) => f.text);
    expect(messages).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/2 emails are ready for your review/),
        "Got your review: 1 to send (1 edited), 1 rejected.",
        "Sent 1 email to the test inbox: Supportbay (Meera Iyer).",
        expect.stringMatching(
          /^Learned from your review: "Keep the email to two short paragraphs\."/,
        ),
        "Review done: 1 sent, 1 rejected.",
      ]),
    );
  });

  it("reopens a paused campaign from its checkpoint and asks again, running nothing", async () => {
    const { base, sent } = await reviewOptions();
    const first = await collect(streamCampaign(base));
    const asked = first.at(-1)!;

    const again = await collect(
      streamCampaign({ ...base, runId: "run-2", request: undefined, reopen: true }),
    );
    for (const event of again) expect(EventSchema.safeParse(event).error).toBeUndefined();
    checkOrdering(again);
    // Only the board and the question: no steps, agents or tool calls ran.
    expect(new Set(again.map((e) => e.type))).toEqual(
      new Set([
        EventType.RUN_STARTED,
        EventType.STATE_SNAPSHOT,
        EventType.STATE_DELTA,
        EventType.TEXT_MESSAGE_START,
        EventType.TEXT_MESSAGE_CONTENT,
        EventType.TEXT_MESSAGE_END,
        EventType.RUN_FINISHED,
      ]),
    );
    const reasked = again.at(-1)!;
    if (reasked.type !== EventType.RUN_FINISHED || asked.type !== EventType.RUN_FINISHED) {
      throw new Error("expected RUN_FINISHED");
    }
    expect(reasked.outcome).toEqual(asked.outcome);
    const browser = await replayInBrowser(again);
    expect(browser.status).toBe("awaiting_approval");
    expect(browser.view!.leads["talentgrid.example"]!.email!.approval?.status).toBe("pending");
    expect(browser.feed.at(-1)?.text).toBe(
      "This campaign is waiting for your review: 2 emails to approve, edit or reject.",
    );
    expect(sent).toEqual([]);
  });

  it("refuses to resume a thread that isn't waiting for a review", async () => {
    const { base } = await reviewOptions();
    const events = await collect(
      streamCampaign({
        ...base,
        threadId: "never-ran",
        resume: { "a.example": { action: "approve" } },
      }),
    );
    for (const event of events) expect(EventSchema.safeParse(event).error).toBeUndefined();
    expect(events.map((e) => e.type)).toEqual([
      EventType.RUN_STARTED,
      EventType.STATE_SNAPSHOT,
      EventType.STATE_DELTA,
      EventType.RUN_ERROR,
    ]);
    expect(events.at(-1)).toMatchObject({ message: "This campaign isn't waiting for a review." });
  });
});
