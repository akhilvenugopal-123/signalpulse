import { JOB_TEAMS, SANDBOX_AS_OF, searchHiringSignals, type JobTeam } from "@signalpulse/sandbox";
import type { NextRequest } from "next/server";

import { clampInt, optionalIsoDate, optionalString, sandboxJson } from "@/lib/sandbox-response";

/**
 * Which companies are hiring for a team, grouped per company.
 * GET /sandbox/api/hiring-signals?team=Security&skills=soc+2,iso+27001&location=India
 *     &postedSince=2026-09-01
 */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;

  const teamParam = optionalString(params.get("team"));
  const team = JOB_TEAMS.find((t) => t.toLowerCase() === teamParam?.toLowerCase());
  if (teamParam && !team) {
    return sandboxJson({ error: `team must be one of: ${JOB_TEAMS.join(", ")}` }, 400);
  }

  const postedSince = optionalIsoDate(params.get("postedSince"));
  if (postedSince === "invalid") {
    return sandboxJson({ error: "postedSince must be a date like 2026-09-01" }, 400);
  }

  const filters = {
    team: team as JobTeam | undefined,
    skills: optionalString(params.get("skills"))?.split(","),
    location: optionalString(params.get("location")),
    postedSince,
    domain: optionalString(params.get("domain")),
    limit: clampInt(params.get("limit"), 25, 1, 50),
  };

  return sandboxJson({ filters, asOf: SANDBOX_AS_OF, results: searchHiringSignals(filters) });
}
