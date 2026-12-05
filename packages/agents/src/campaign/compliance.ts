/**
 * The campaign's side of A2A: it asks Acme Trust's compliance agent (packages/compliance-agent)
 * whether each company may be contacted, and obeys the answer. Twice: the prospector screens
 * every company the search finds, and the sender screens each approved email again right before
 * it goes out, because a company can opt out between the draft and the rep's approval.
 *
 * The campaign never reads the CRM itself. It finds the agent from its agent card and talks to it
 * with the official A2A client, so the same code works against the in-process agent (scripts,
 * tests), the app's /api/a2a/compliance endpoint, or another team's compliance agent.
 */
import { Role, type Message } from "@a2a-js/sdk";
import {
  ClientFactory,
  DefaultAgentCardResolver,
  JsonRpcTransportFactory,
} from "@a2a-js/sdk/client";
import {
  createComplianceHttpHandler,
  SCREEN_SKILL,
  type ComplianceSource,
  type CrmRecord,
  type Verdict,
} from "@signalpulse/compliance-agent";
import { z } from "zod";

import type { ToolActivity } from "../research/mcp-tools";

export type { CrmRecord, Verdict };

export interface ScreenOptions {
  /** The rep asked to skip companies already in the CRM. */
  skipExisting: boolean;
  signal?: AbortSignal;
}

/** Whatever answers "may we contact these companies?". */
export interface ComplianceGate {
  screen(domains: string[], options: ScreenOptions): Promise<Verdict[]>;
}

export interface ComplianceConnectOptions {
  /** The agent's A2A endpoint, e.g. http://localhost:3000/api/a2a/compliance. Default: in-process. */
  url?: string;
  /** Data source for the in-process agent. Default: the sandbox CRM. */
  source?: ComplianceSource;
}

const IN_PROCESS_URL = "http://in-process.invalid/a2a/compliance";

/**
 * The reply comes from another agent, so it's checked like any other untrusted input: a verdict
 * that doesn't match the schema, or a domain we didn't ask about, fails the whole screen.
 */
const verdictsSchema = z.object({
  verdicts: z.array(
    z.object({
      domain: z.string(),
      allowed: z.boolean(),
      reason: z.string().nullable(),
      record: z
        .object({
          domain: z.string(),
          companyName: z.string().optional(),
          status: z.enum(["in_pipeline", "customer", "closed_lost", "do_not_contact"]),
          stage: z.string().optional(),
        })
        .nullable(),
    }),
  ),
});

function dataOf(message: Message): unknown {
  return message.parts.find((part) => part.content?.$case === "data")?.content?.value;
}

/**
 * A gate that asks the compliance agent. On first use it reads the agent card (discovery), picks
 * the transport the card offers, and keeps that client for later calls.
 */
export function complianceAgent(options: ComplianceConnectOptions = {}): ComplianceGate {
  const handler = options.url
    ? undefined
    : createComplianceHttpHandler({ ...(options.source && { source: options.source }) });
  const fetchImpl: typeof fetch = handler
    ? (input, init) => handler.fetch(new Request(input, init))
    : fetch;
  const factory = new ClientFactory({
    transports: [new JsonRpcTransportFactory({ fetchImpl })],
    cardResolver: new DefaultAgentCardResolver({ fetchImpl }),
  });
  // The card path is resolved relative to the base URL, so the base needs its trailing slash:
  // ".../compliance/" + ".well-known/agent-card.json", not ".../.well-known/agent-card.json".
  const base = (options.url ?? IN_PROCESS_URL).replace(/\/?$/, "/");
  let connecting: ReturnType<ClientFactory["createFromUrl"]> | undefined;
  const connect = () => {
    connecting ??= factory.createFromUrl(base).catch((error: unknown) => {
      connecting = undefined; // try discovery again next time
      throw error;
    });
    return connecting;
  };

  return {
    async screen(domains, { skipExisting, signal }) {
      if (domains.length === 0) return [];
      const client = await connect();
      const result = await client.sendMessage(
        {
          tenant: "",
          message: {
            messageId: crypto.randomUUID(),
            contextId: "",
            taskId: "",
            role: Role.ROLE_USER,
            parts: [
              {
                content: { $case: "data", value: { skill: SCREEN_SKILL, domains, skipExisting } },
                metadata: undefined,
                filename: "",
                mediaType: "application/json",
              },
            ],
            metadata: undefined,
            extensions: [],
            referenceTaskIds: [],
          },
          configuration: undefined,
          metadata: undefined,
        },
        { ...(signal && { signal }) },
      );
      if (!("messageId" in result)) {
        throw new Error("The compliance agent started a task instead of answering");
      }
      const data = dataOf(result);
      const parsed = verdictsSchema.safeParse(data);
      if (!parsed.success) {
        const error = (data as { error?: unknown } | undefined)?.error;
        throw new Error(
          `The compliance agent's reply had no valid verdicts${typeof error === "string" ? `: ${error}` : ""}`,
        );
      }
      const asked = new Set(domains);
      const verdicts = parsed.data.verdicts as Verdict[];
      const unknown = verdicts.find((v) => !asked.has(v.domain));
      if (unknown)
        throw new Error(
          `The compliance agent answered about ${unknown.domain}, which wasn't asked`,
        );
      return verdicts;
    },
  };
}

/** The gate, reporting each A2A call to the live activity feed (like observeTools for MCP). */
export function observeCompliance(
  gate: ComplianceGate,
  onActivity: (activity: ToolActivity) => void,
  idPrefix: string,
): ComplianceGate {
  let calls = 0;
  const name = "compliance_agent";
  return {
    async screen(domains, options) {
      const callId = `${idPrefix}-a2a-${++calls}`;
      onActivity({
        phase: "start",
        callId,
        name,
        args: { skill: SCREEN_SKILL, domains, skipExisting: options.skipExisting },
      });
      const started = performance.now();
      const end = (ok: boolean, summary: string) =>
        onActivity({
          phase: "end",
          callId,
          name,
          ok,
          latencyMs: Math.round(performance.now() - started),
          summary,
        });
      try {
        const verdicts = await gate.screen(domains, options);
        const blocked = verdicts.filter((v) => !v.allowed).length;
        end(true, `${verdicts.length - blocked} allowed, ${blocked} blocked`);
        return verdicts;
      } catch (error) {
        end(false, error instanceof Error ? error.message : String(error));
        throw error;
      }
    },
  };
}
