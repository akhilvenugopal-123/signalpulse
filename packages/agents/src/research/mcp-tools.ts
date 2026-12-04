/**
 * The agent's side of MCP: connects a client to the research server, lists its tools as
 * function declarations for the model, and calls them. The agent never imports the tools
 * directly, so the same code works against the in-process sandbox server, the app's
 * /api/mcp/research endpoint, or any other MCP server with these tools.
 */
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { portableJsonSchema, type JsonSchema, type ToolDefinition } from "@signalpulse/llm";
import { createResearchHttpHandler, type ResearchSource } from "@signalpulse/mcp-research";

export interface ToolOutcome {
  /** The text content of the result (what an MCP client shows a model). */
  text: string;
  structured?: Record<string, unknown>;
  isError: boolean;
}

export interface ResearchTools {
  definitions: ToolDefinition[];
  call(name: string, args: Record<string, unknown>): Promise<ToolOutcome>;
  close(): Promise<void>;
}

export interface ConnectOptions {
  /** An MCP endpoint, e.g. http://localhost:3000/api/mcp/research. Default: in-process server. */
  url?: string;
  /** Data source for the in-process server. Default: the sandbox. */
  source?: ResearchSource;
}

const IN_PROCESS_URL = "http://in-process.invalid/mcp/research";

export async function connectResearchTools(options: ConnectOptions = {}): Promise<ResearchTools> {
  const handler = options.url ? undefined : createResearchHttpHandler({ source: options.source });
  const transport = new StreamableHTTPClientTransport(new URL(options.url ?? IN_PROCESS_URL), {
    ...(handler && { fetch: (url, init) => handler.fetch(new Request(url, init)) }),
  });
  const client = new Client({ name: "signalpulse-research-agent", version: "0.1.0" });
  await client.connect(transport);

  const { tools } = await client.listTools();
  const definitions: ToolDefinition[] = tools.map((tool) => ({
    name: tool.name,
    description: tool.description ?? tool.title ?? tool.name,
    parameters: portableJsonSchema(tool.inputSchema as JsonSchema),
  }));

  return {
    definitions,
    async call(name, args) {
      const result = await client.callTool({ name, arguments: args });
      const content = Array.isArray(result.content) ? result.content : [];
      const text = content
        .map((part) => (part.type === "text" ? part.text : ""))
        .filter(Boolean)
        .join("\n");
      return {
        text,
        structured: result.structuredContent as Record<string, unknown> | undefined,
        isError: result.isError === true,
      };
    },
    async close() {
      await client.close();
      await handler?.close();
    },
  };
}

/** One tool call as the live UI sees it: when it starts, and how it ended. */
export type ToolActivity =
  | { phase: "start"; callId: string; name: string; args: Record<string, unknown> }
  | {
      phase: "end";
      callId: string;
      name: string;
      ok: boolean;
      latencyMs: number;
      /** One line about the result, e.g. `Read "Pricing"`. Never the page text itself. */
      summary: string;
    };

const RESULT_NOUNS: Record<string, string> = {
  search_companies: "companies",
  find_hiring_signals: "open roles",
  search_news: "articles",
};

/** A one-line, display-only description of a tool result. */
export function summarizeToolResult(name: string, outcome: ToolOutcome): string {
  const s = outcome.structured;
  if (outcome.isError || !s) return outcome.text.split("\n")[0]!.slice(0, 160);
  if (Array.isArray(s.results)) return `${s.results.length} ${RESULT_NOUNS[name] ?? "results"}`;
  if (name === "fetch_page") {
    const hidden = s.hiddenContent as { passages: number } | undefined;
    const title = typeof s.title === "string" && s.title ? `"${s.title}"` : String(s.url);
    return `Read ${title}${hidden ? `, removed ${hidden.passages} hidden passage(s)` : ""}`;
  }
  if (Array.isArray(s.technologies)) {
    const names = (s.technologies as { name: string }[]).map((t) => t.name);
    return names.length > 0 ? `Detected ${names.join(", ")}` : "No technologies detected";
  }
  return "Done";
}

/**
 * Wraps the tools so every call is reported as it starts and ends, for the live UI. The agent
 * and the tools are unchanged; the summary describes the result without passing page text on.
 */
export function observeTools(
  tools: ResearchTools,
  onActivity: (activity: ToolActivity) => void,
  idPrefix: string,
): ResearchTools {
  let calls = 0;
  return {
    definitions: tools.definitions,
    close: () => tools.close(),
    async call(name, args) {
      const callId = `${idPrefix}-${++calls}`;
      onActivity({ phase: "start", callId, name, args });
      const started = performance.now();
      try {
        const outcome = await tools.call(name, args);
        onActivity({
          phase: "end",
          callId,
          name,
          ok: !outcome.isError,
          latencyMs: Math.round(performance.now() - started),
          summary: summarizeToolResult(name, outcome),
        });
        return outcome;
      } catch (error) {
        onActivity({
          phase: "end",
          callId,
          name,
          ok: false,
          latencyMs: Math.round(performance.now() - started),
          summary: error instanceof Error ? error.message : String(error),
        });
        throw error;
      }
    },
  };
}
