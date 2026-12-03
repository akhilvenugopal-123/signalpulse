/**
 * Sandbox mode: every tool answers from the fictional internet in @signalpulse/sandbox.
 * No network, no keys, and the same answer every time, which is what makes evals repeatable.
 */
import {
  SANDBOX_AS_OF,
  SANDBOX_BASE_PATH,
  sandboxResponse,
  searchCompanies,
  searchHiringSignals,
  searchNews,
  sitePath,
} from "@signalpulse/sandbox";

import { OutOfScopeUrlError, type ResearchSource } from "./source";

/**
 * Maps any way of naming a sandbox page to its sandbox path:
 *
 *   /sandbox/sites/supportbay.example/security            (as other tools return it)
 *   http://localhost:3000/sandbox/news/supportbay-series-a  (full URL of the running app)
 *   https://supportbay.example/security                    (the company's "real" address)
 *
 * Returns null for anything else: sandbox mode never reaches the real web.
 */
export function toSandboxPath(input: string): string | null {
  let url: URL;
  try {
    url = new URL(input.trim(), "http://sandbox.invalid");
  } catch {
    return null;
  }
  const pathname =
    url.pathname.length > 1 && url.pathname.endsWith("/")
      ? url.pathname.slice(0, -1)
      : url.pathname;

  if (pathname === SANDBOX_BASE_PATH || pathname.startsWith(`${SANDBOX_BASE_PATH}/`)) {
    return pathname;
  }
  if (url.hostname.endsWith(".example")) {
    return sitePath(url.hostname, pathname);
  }
  return null;
}

export const sandboxSource: ResearchSource = {
  mode: "sandbox",
  asOf: SANDBOX_AS_OF,

  async searchCompanies({ query, ...filters }) {
    return searchCompanies({ q: query, ...filters });
  },

  async findHiringSignals(filters) {
    return searchHiringSignals(filters);
  },

  async searchNews({ query, limit }) {
    return searchNews(query, limit);
  },

  async fetch(url) {
    const path = toSandboxPath(url);
    if (path === null) {
      throw new OutOfScopeUrlError(
        `"${url}" is outside the sandbox. In sandbox mode only sandbox pages can be read: ` +
          'URLs returned by the other tools, or company sites such as "https://supportbay.example".',
      );
    }
    const response = sandboxResponse(path);
    if (!response) return null;
    return { url: path, status: 200, ...response };
  },
};
