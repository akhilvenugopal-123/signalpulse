/**
 * Runs the research server over stdio, for local MCP clients (the MCP Inspector, Claude Desktop,
 * or an agent that spawns it). stdout carries the protocol, so this file logs only to stderr.
 *
 *   node --import tsx packages/mcp-research/src/stdio.ts
 */
import { serveStdio } from "@modelcontextprotocol/server/stdio";

import { sandboxSource } from "./sandbox-source";
import { createResearchServer, SERVER_NAME } from "./server";

const handle = serveStdio(() => createResearchServer(sandboxSource), {
  onerror: (error) => console.error(`[${SERVER_NAME}]`, error),
});
console.error(`[${SERVER_NAME}] serving on stdio (${sandboxSource.mode} mode)`);

const shutdown = () => {
  void handle.close().finally(() => process.exit(0));
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
