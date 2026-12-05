/**
 * The compliance agent, served over A2A (Agent2Agent). It's a separate agent with its own job:
 * it owns Acme Trust's CRM and do-not-contact list, and other agents ask it before they contact
 * anyone. The campaign never reads the CRM itself; it sends this agent a message and obeys the
 * answer. In a real company this agent would belong to another team (legal, RevOps) and run as
 * its own service; A2A is the contract between the two.
 *
 * What A2A gives us: an agent card (a public description of the agent, its skills and how to
 * call it) and a standard message format over JSON-RPC, so any A2A client can use this agent
 * without knowing how it's built. The handler takes web Requests, so the same code serves the
 * Next.js route (/api/a2a/compliance) and the in-process copy that scripts and tests use.
 */
import {
  A2A_PROTOCOL_VERSION,
  A2A_VERSION_HEADER,
  AGENT_CARD_PATH,
  Extensions,
  formatSSEErrorEvent,
  formatSSEEvent,
  HTTP_EXTENSION_HEADER,
  Role,
  SSE_HEADERS,
  type AgentCard,
  type Message,
  type Part,
} from "@a2a-js/sdk";
import {
  DefaultRequestHandler,
  defaultServerCallContextBuilder,
  InMemoryTaskStore,
  JsonRpcTransportHandler,
  UnauthenticatedUser,
  validateVersion,
  type AgentExecutor,
} from "@a2a-js/sdk/server";
import { z } from "zod";

import { normalizeDomain, sandboxComplianceSource, screen, type ComplianceSource } from "./policy";

export const SCREEN_SKILL = "screen_prospects";

/** The most domains one message may ask about. */
const MAX_DOMAINS = 100;

const screenRequestSchema = z.object({
  skill: z.literal(SCREEN_SKILL).optional(),
  domains: z.array(z.string().max(253)).min(1).max(MAX_DOMAINS),
  skipExisting: z.boolean().default(true),
});

/** The agent card. `url` is where the JSON-RPC endpoint is served. */
export function complianceAgentCard(url: string): AgentCard {
  return {
    name: "Acme Trust Compliance Agent",
    description:
      "Owns Acme Trust's CRM and do-not-contact list. Ask it before contacting a company: it says " +
      "which companies may be contacted and why the others may not.",
    supportedInterfaces: [
      { url, protocolBinding: "JSONRPC", protocolVersion: A2A_PROTOCOL_VERSION, tenant: "" },
    ],
    provider: { organization: "Acme Trust (fictional)", url: "https://acme-trust.example" },
    version: "1.0.0",
    capabilities: { streaming: false, pushNotifications: false, extensions: [] },
    securitySchemes: {},
    securityRequirements: [],
    defaultInputModes: ["application/json", "text/plain"],
    defaultOutputModes: ["application/json", "text/plain"],
    skills: [
      {
        id: SCREEN_SKILL,
        name: "Screen prospects",
        description:
          'Send a data part {"domains": [...], "skipExisting": true} (or text naming the domains). ' +
          "Replies with one verdict per domain: allowed, the reason if not, and the CRM record. " +
          "Do-not-contact always blocks; existing customers and open deals block when skipExisting " +
          "is true; closed-lost deals may be contacted again.",
        tags: ["compliance", "crm", "do-not-contact"],
        examples: [
          'Screen {"domains": ["supportbay.example", "ledgerkite.example"], "skipExisting": true}',
          "May we contact ledgerkite.example?",
        ],
        inputModes: ["application/json", "text/plain"],
        outputModes: ["application/json", "text/plain"],
        securityRequirements: [],
      },
    ],
    signatures: [],
  };
}

function dataPart(value: unknown): Part {
  return { content: { $case: "data", value }, metadata: undefined, filename: "", mediaType: "" };
}

function textPart(value: string): Part {
  return { content: { $case: "text", value }, metadata: undefined, filename: "", mediaType: "" };
}

const DOMAIN_IN_TEXT = /\b(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}\b/gi;

/** A data part if there is one; otherwise domains named in the text ("May we contact x.example?"). */
function readRequest(message: Message): z.infer<typeof screenRequestSchema> | { error: string } {
  const data = message.parts.find((part) => part.content?.$case === "data")?.content?.value;
  if (data !== undefined) {
    const parsed = screenRequestSchema.safeParse(data);
    return parsed.success
      ? parsed.data
      : { error: `Invalid request: ${z.prettifyError(parsed.error)}` };
  }
  const text = message.parts
    .map((part) => (part.content?.$case === "text" ? part.content.value : ""))
    .join("\n");
  const domains = [...new Set(text.match(DOMAIN_IN_TEXT) ?? [])].slice(0, MAX_DOMAINS);
  return domains.length > 0
    ? { domains, skipExisting: true }
    : { error: "Name at least one company domain to screen." };
}

function reply(request: Message, parts: Part[]): Message {
  return {
    messageId: crypto.randomUUID(),
    contextId: request.contextId,
    taskId: "",
    role: Role.ROLE_AGENT,
    parts,
    metadata: undefined,
    extensions: [],
    referenceTaskIds: [],
  };
}

/**
 * Answers with a single Message, not a Task: screening takes milliseconds, so there's no
 * long-running work to track.
 */
export function createComplianceExecutor(source: ComplianceSource): AgentExecutor {
  return {
    async execute(context, bus) {
      const message = context.userMessage;
      const request = readRequest(message);
      if ("error" in request) {
        bus.publish({
          kind: "message",
          data: reply(message, [textPart(request.error), dataPart({ error: request.error })]),
        });
        bus.finished();
        return;
      }
      const verdicts = await screen(source, request);
      const blocked = verdicts.filter((v) => !v.allowed);
      const summary =
        blocked.length === 0
          ? `All ${verdicts.length} may be contacted.`
          : `${verdicts.length - blocked.length} of ${verdicts.length} may be contacted. ` +
            blocked.map((v) => `${v.domain}: ${v.reason}.`).join(" ");
      bus.publish({
        kind: "message",
        data: reply(message, [textPart(summary), dataPart({ verdicts })]),
      });
      bus.finished();
    },
    async cancelTask() {
      // Nothing to cancel: every request is answered at once.
    },
  };
}

export interface ComplianceHttpOptions {
  source?: ComplianceSource;
  onerror?: (error: unknown) => void;
}

export interface ComplianceHttpHandler {
  /**
   * GET <endpoint> or GET <endpoint>/.well-known/agent-card.json: the agent card.
   * POST <endpoint>: A2A JSON-RPC (SendMessage and the other A2A methods).
   */
  fetch(request: Request): Promise<Response>;
}

const CARD_SUFFIX = `/${AGENT_CARD_PATH}`;

function jsonResponse(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), {
    ...init,
    headers: { "content-type": "application/json", ...init.headers },
  });
}

export function createComplianceHttpHandler(
  options: ComplianceHttpOptions = {},
): ComplianceHttpHandler {
  // The card's URL is filled in per request (the endpoint's own address), so the handler works
  // wherever it's mounted. The request handler only uses the card for versions and capabilities.
  const baseCard = complianceAgentCard("http://placeholder.invalid/a2a/compliance");
  const requestHandler = new DefaultRequestHandler(
    baseCard,
    new InMemoryTaskStore(),
    createComplianceExecutor(options.source ?? sandboxComplianceSource),
  );
  const transport = new JsonRpcTransportHandler(requestHandler);

  return {
    async fetch(request) {
      const url = new URL(request.url);
      const endpoint = url.pathname.endsWith(CARD_SUFFIX)
        ? url.pathname.slice(0, -CARD_SUFFIX.length)
        : url.pathname.replace(/\/$/, "");

      if (request.method === "GET") {
        return jsonResponse(complianceAgentCard(`${url.origin}${endpoint}`), {
          headers: { "cache-control": "public, max-age=300" },
        });
      }
      if (request.method !== "POST") {
        return new Response("Method not allowed", { status: 405, headers: { allow: "GET, POST" } });
      }

      let body: Record<string, unknown>;
      try {
        body = (await request.json()) as Record<string, unknown>;
      } catch {
        return jsonResponse({
          jsonrpc: "2.0",
          id: null,
          error: { code: -32700, message: "Parse error" },
        });
      }
      const id = (body?.id as string | number | null | undefined) ?? null;
      try {
        const headers = Object.fromEntries(request.headers.entries());
        const context = defaultServerCallContextBuilder({
          extensions: Extensions.parseServiceParameter(
            request.headers.get(HTTP_EXTENSION_HEADER) ?? undefined,
          ),
          user: new UnauthenticatedUser(),
          headers,
          requestedVersion: request.headers.get(A2A_VERSION_HEADER) ?? undefined,
        });
        validateVersion(context.requestedVersion, baseCard, "JSONRPC");
        const result = await transport.handle(body, context);
        if (typeof (result as AsyncGenerator)[Symbol.asyncIterator] !== "function") {
          return jsonResponse(result);
        }
        // Streaming methods: Server-Sent Events, as the A2A JSON-RPC binding specifies.
        const stream = result as AsyncGenerator<unknown>;
        const encoder = new TextEncoder();
        return new Response(
          new ReadableStream({
            async start(controller) {
              try {
                for await (const event of stream)
                  controller.enqueue(encoder.encode(formatSSEEvent(event)));
              } catch (error) {
                options.onerror?.(error);
                const rpcError = {
                  jsonrpc: "2.0",
                  id,
                  error: JsonRpcTransportHandler.mapToJSONRPCError(error),
                };
                controller.enqueue(encoder.encode(formatSSEErrorEvent(rpcError)));
              } finally {
                controller.close();
              }
            },
          }),
          { headers: SSE_HEADERS },
        );
      } catch (error) {
        options.onerror?.(error);
        return jsonResponse({
          jsonrpc: "2.0",
          id,
          error: JsonRpcTransportHandler.mapToJSONRPCError(error),
        });
      }
    },
  };
}

export { normalizeDomain };
