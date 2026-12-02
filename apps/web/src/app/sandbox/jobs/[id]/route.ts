/**
 * Renders a fake job posting on "Sandbox Jobs", e.g. /sandbox/jobs/sb-security-compliance-lead,
 * which you reach from a company's careers page. Not a React page: it returns the plain HTML built
 * by jobResponse in packages/sandbox/src/render.ts.
 */
import { jobPostings, jobResponse } from "@signalpulse/sandbox";
import type { NextRequest } from "next/server";

import { toHttpResponse } from "@/lib/sandbox-response";

export function generateStaticParams() {
  return jobPostings.map((job) => ({ id: job.id }));
}

export async function GET(_request: NextRequest, ctx: RouteContext<"/sandbox/jobs/[id]">) {
  const { id } = await ctx.params;
  return toHttpResponse(jobResponse(id));
}
