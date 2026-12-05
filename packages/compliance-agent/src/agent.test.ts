import { A2A_VERSION_HEADER, AGENT_CARD_PATH, Role, type Message } from "@a2a-js/sdk";
import {
  ClientFactory,
  DefaultAgentCardResolver,
  JsonRpcTransportFactory,
  type Client,
} from "@a2a-js/sdk/client";
import { describe, expect, it } from "vitest";

import { createComplianceHttpHandler, SCREEN_SKILL } from "./agent";
import {
  exclusionReason,
  normalizeDomain,
  screen,
  type ComplianceSource,
  type Verdict,
} from "./policy";

const ENDPOINT = "http://agents.test/api/a2a/compliance";

async function connect(source?: ComplianceSource): Promise<Client> {
  const handler = createComplianceHttpHandler({ ...(source && { source }) });
  const fetchImpl: typeof fetch = (input, init) => handler.fetch(new Request(input, init));
  const factory = new ClientFactory({
    transports: [new JsonRpcTransportFactory({ fetchImpl })],
    cardResolver: new DefaultAgentCardResolver({ fetchImpl }),
  });
  // Trailing slash: the card path is resolved relative to the base URL.
  return factory.createFromUrl(`${ENDPOINT}/`);
}

function userMessage(parts: Message["parts"]): Message {
  return {
    messageId: crypto.randomUUID(),
    contextId: "",
    taskId: "",
    role: Role.ROLE_USER,
    parts,
    metadata: undefined,
    extensions: [],
    referenceTaskIds: [],
  };
}

async function send(client: Client, parts: Message["parts"]): Promise<Message> {
  const result = await client.sendMessage({
    tenant: "",
    message: userMessage(parts),
    configuration: undefined,
    metadata: undefined,
  });
  // A2A replies with a Message (an answer) or a Task (long-running work); this agent always answers.
  if (!("messageId" in result)) throw new Error("Expected a Message, got a Task");
  return result;
}

const part = (content: NonNullable<Message["parts"][number]["content"]>) => ({
  content,
  metadata: undefined,
  filename: "",
  mediaType: "",
});

function verdictsOf(message: Message): Verdict[] {
  const data = message.parts.find((p) => p.content?.$case === "data")?.content?.value as {
    verdicts: Verdict[];
  };
  return data.verdicts;
}

describe("compliance policy", () => {
  const record = (status: "in_pipeline" | "customer" | "closed_lost" | "do_not_contact") => ({
    domain: "x.example",
    status,
    stage: status === "in_pipeline" ? "Demo booked" : undefined,
  });

  it("always blocks do-not-contact, and existing accounts only when asked to skip them", () => {
    expect(exclusionReason(record("do_not_contact"), false)).toBe("On the do-not-contact list");
    expect(exclusionReason(record("in_pipeline"), true)).toBe(
      "Already in the CRM pipeline (Demo booked)",
    );
    expect(exclusionReason(record("in_pipeline"), false)).toBeNull();
    expect(exclusionReason(record("customer"), true)).toBe("Already a customer");
    expect(exclusionReason(record("closed_lost"), true)).toBeNull();
    expect(exclusionReason(null, true)).toBeNull();
  });

  it("normalizes and de-duplicates domains", async () => {
    expect(normalizeDomain(" https://www.Ledgerkite.example/pricing?x=1 ")).toBe(
      "ledgerkite.example",
    );
    const lookups: string[] = [];
    const source: ComplianceSource = {
      lookup: async (domain) => (lookups.push(domain), null),
    };
    const verdicts = await screen(source, {
      domains: ["a.example", "A.example", "www.a.example"],
      skipExisting: true,
    });
    expect(verdicts).toHaveLength(1);
    expect(lookups).toEqual(["a.example"]);
  });
});

describe("compliance agent over A2A", () => {
  it("publishes an agent card with the screen skill and its own endpoint", async () => {
    const handler = createComplianceHttpHandler();
    for (const path of ["", `/${AGENT_CARD_PATH}`]) {
      const response = await handler.fetch(new Request(`${ENDPOINT}${path}`));
      const card = (await response.json()) as {
        name: string;
        skills: { id: string }[];
        supportedInterfaces: { url: string }[];
      };
      expect(card.name).toBe("Acme Trust Compliance Agent");
      expect(card.skills.map((s) => s.id)).toEqual([SCREEN_SKILL]);
      expect(card.supportedInterfaces[0]?.url).toBe(ENDPOINT);
    }
  });

  it("screens the demo prospects: Ledgerkite is blocked, the rest may be contacted", async () => {
    const client = await connect();
    const reply = await send(client, [
      part({
        $case: "data",
        value: {
          skill: SCREEN_SKILL,
          domains: ["supportbay.example", "ledgerkite.example", "tallyverse.example"],
          skipExisting: true,
        },
      }),
    ]);
    expect(reply.role).toBe(Role.ROLE_AGENT);
    const verdicts = verdictsOf(reply);
    expect(verdicts.map((v) => [v.domain, v.allowed])).toEqual([
      ["supportbay.example", true],
      ["ledgerkite.example", false],
      ["tallyverse.example", true],
    ]);
    expect(verdicts[1]!.reason).toBe("Already in the CRM pipeline (Discovery call booked)");
    const text = reply.parts.find((p) => p.content?.$case === "text")?.content?.value;
    expect(text).toContain("2 of 3 may be contacted");
  });

  it("lets Ledgerkite through when the rep didn't ask to skip CRM accounts", async () => {
    const client = await connect();
    const reply = await send(client, [
      part({ $case: "data", value: { domains: ["ledgerkite.example"], skipExisting: false } }),
    ]);
    expect(verdictsOf(reply)[0]!.allowed).toBe(true);
  });

  it("understands a plain-text question from another agent", async () => {
    const client = await connect();
    const reply = await send(client, [
      part({ $case: "text", value: "May we contact ledgerkite.example and supportbay.example?" }),
    ]);
    expect(verdictsOf(reply).map((v) => v.allowed)).toEqual([false, true]);
  });

  it("answers a bad request with an error instead of verdicts", async () => {
    const client = await connect();
    const reply = await send(client, [part({ $case: "data", value: { domains: [] } })]);
    const data = reply.parts.find((p) => p.content?.$case === "data")?.content?.value;
    expect(data).toHaveProperty("error");
    expect(data).not.toHaveProperty("verdicts");
  });

  it("reads its CRM on every request, so a new opt-out applies at once", async () => {
    const optedOut = new Set<string>();
    const client = await connect({
      lookup: async (domain) =>
        optedOut.has(domain) ? { domain, status: "do_not_contact" } : null,
    });
    const ask = async () =>
      verdictsOf(
        await send(client, [part({ $case: "data", value: { domains: ["supportbay.example"] } })]),
      )[0]!;
    expect((await ask()).allowed).toBe(true);
    optedOut.add("supportbay.example");
    expect(await ask()).toMatchObject({ allowed: false, reason: "On the do-not-contact list" });
  });

  it("rejects malformed JSON and clients that don't speak A2A 1.0", async () => {
    const handler = createComplianceHttpHandler();
    const garbage = await handler.fetch(
      new Request(ENDPOINT, {
        method: "POST",
        body: "{not json",
        headers: { "content-type": "application/json" },
      }),
    );
    expect(((await garbage.json()) as { error: { code: number } }).error.code).toBe(-32700);

    const old = await handler.fetch(
      new Request(ENDPOINT, {
        method: "POST",
        headers: { "content-type": "application/json", [A2A_VERSION_HEADER]: "0.3" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "SendMessage", params: {} }),
      }),
    );
    expect(((await old.json()) as { error?: unknown }).error).toBeDefined();
  });
});
