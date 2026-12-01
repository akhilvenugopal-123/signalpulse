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
