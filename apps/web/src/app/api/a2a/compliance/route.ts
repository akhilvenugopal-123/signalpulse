/**
 * Renders no UI: serves Acme Trust's compliance agent over A2A (Agent2Agent) at
 * /api/a2a/compliance. GET returns the agent card; POST takes A2A JSON-RPC messages. The agent
 * itself lives in packages/compliance-agent; this file only connects Next.js requests to it.
 */
import { createComplianceHttpHandler } from "@signalpulse/compliance-agent";

const handler = createComplianceHttpHandler({
  onerror: (error) => console.error("[a2a/compliance]", error),
});

export function GET(request: Request) {
  return handler.fetch(request);
}

export function POST(request: Request) {
  return handler.fetch(request);
}
