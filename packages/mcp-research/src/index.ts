/**
 * SignalPulse's research tools as an MCP server: company search, hiring signals, news, page
 * reading and tech-stack detection. Serve it over stdio (src/stdio.ts) or HTTP
 * (createResearchHttpHandler, mounted by the web app at /api/mcp/research).
 */
export { createResearchServer, SERVER_NAME, SERVER_VERSION, TOOL_NAMES } from "./server";
export {
  createResearchHttpHandler,
  type ResearchHttpHandler,
  type ResearchHttpOptions,
} from "./http";
export { sandboxSource, toSandboxPath } from "./sandbox-source";
export { OutOfScopeUrlError, type FetchedResource, type ResearchSource } from "./source";
export { extractPage, type ExtractedPage } from "./extract";
export { detectTechnologies, RULES as TECH_RULES } from "./tech-stack";
export * from "./schemas";
