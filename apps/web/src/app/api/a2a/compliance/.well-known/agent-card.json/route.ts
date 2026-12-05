/**
 * Renders no UI: the compliance agent's card at the standard A2A discovery path,
 * /api/a2a/compliance/.well-known/agent-card.json, so A2A clients given only the agent's base
 * URL can find it.
 */
import { createComplianceHttpHandler } from "@signalpulse/compliance-agent";

const handler = createComplianceHttpHandler();

export function GET(request: Request) {
  return handler.fetch(request);
}
