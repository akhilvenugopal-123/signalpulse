import { SANDBOX_AS_OF, searchNews } from "@signalpulse/sandbox";
import type { NextRequest } from "next/server";

import { clampInt, sandboxJson } from "@/lib/sandbox-response";

/**
 * Funding and company news search.
 * GET /sandbox/api/news?q=saas+enterprise+customer+india&limit=10
 */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const query = params.get("q") ?? "";
  const limit = clampInt(params.get("limit"), 10, 1, 25);

  return sandboxJson({ query, asOf: SANDBOX_AS_OF, results: searchNews(query, limit) });
}
