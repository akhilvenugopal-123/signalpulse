import { SANDBOX_AS_OF, searchCompanies } from "@signalpulse/sandbox";
import type { NextRequest } from "next/server";

import {
  clampInt,
  optionalInt,
  optionalIsoDate,
  optionalString,
  sandboxJson,
} from "@/lib/sandbox-response";

/**
 * Firmographic company search: the prospecting starting point.
 * GET /sandbox/api/companies?industry=b2b+saas&country=India&fundedSince=2026-05-15
 *     &minEmployees=30
 */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const fundedSince = optionalIsoDate(params.get("fundedSince"));
  if (fundedSince === "invalid") {
    return sandboxJson({ error: "fundedSince must be a date like 2026-05-15" }, 400);
  }

  const filters = {
    q: optionalString(params.get("q")),
    industry: optionalString(params.get("industry")),
    country: optionalString(params.get("country")),
    fundingRound: optionalString(params.get("fundingRound")),
    fundedSince,
    minEmployees: optionalInt(params.get("minEmployees")),
    maxEmployees: optionalInt(params.get("maxEmployees")),
    limit: clampInt(params.get("limit"), 25, 1, 50),
  };

  return sandboxJson({ filters, asOf: SANDBOX_AS_OF, results: searchCompanies(filters) });
}
