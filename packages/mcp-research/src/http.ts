/**
 * The research server over HTTP, as a web-standard (Request) => Response handler. Next.js mounts
 * it at /api/mcp/research; tests call its fetch() directly with no network.
 *
 * Stateless: every request gets a fresh server from the factory, which suits serverless
 * hosting. Older (2025-spec) clients are served statelessly too.
 */
import {
  createMcpHandler,
  localhostAllowedOrigins,
  originValidationResponse,
} from "@modelcontextprotocol/server";

import { sandboxSource } from "./sandbox-source";
import { createResearchServer } from "./server";
import type { ResearchSource } from "./source";

export interface ResearchHttpOptions {
  source?: ResearchSource;
  /**
   * Extra browser origins (hostnames) allowed to call the endpoint. Localhost is always allowed,
   * and server-side clients send no Origin header, so they always pass.
   */
  allowedOrigins?: string[];
  onerror?: (error: Error) => void;
}

export interface ResearchHttpHandler {
  fetch(request: Request): Promise<Response>;
  close(): Promise<void>;
}

export function createResearchHttpHandler(options: ResearchHttpOptions = {}): ResearchHttpHandler {
  const source = options.source ?? sandboxSource;
  const mcp = createMcpHandler(() => createResearchServer(source), { onerror: options.onerror });
  const origins = [...localhostAllowedOrigins(), ...(options.allowedOrigins ?? [])];

  return {
    async fetch(request) {
      // The MCP spec asks HTTP servers to check Origin, so a web page on another site can't
      // drive the tools from a visitor's browser. Rejected requests get a 403.
      const rejected = originValidationResponse(request, origins);
      if (rejected) return rejected;
      return mcp.fetch(request);
    },
    close: () => mcp.close(),
  };
}
