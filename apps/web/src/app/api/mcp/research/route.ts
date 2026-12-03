/**
 * Renders no UI: serves the research MCP server (sandbox mode) over HTTP at /api/mcp/research,
 * so MCP clients and the hosted agent can call the research tools. The server itself lives in
 * packages/mcp-research; this file only connects Next.js requests to it.
 */
import { createResearchHttpHandler } from "@signalpulse/mcp-research";

const handler = createResearchHttpHandler({
  onerror: (error) => console.error("[mcp/research]", error),
});

// MCP clients POST JSON-RPC messages. GET and DELETE are answered too, so clients that try
// them (older session-based ones) get a proper protocol response instead of a Next.js 405 page.
export function POST(request: Request) {
  return handler.fetch(request);
}

export function GET(request: Request) {
  return handler.fetch(request);
}

export function DELETE(request: Request) {
  return handler.fetch(request);
}
