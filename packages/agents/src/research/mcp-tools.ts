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
