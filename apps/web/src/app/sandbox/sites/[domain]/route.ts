import { companies, siteResponse } from "@signalpulse/sandbox";
import type { NextRequest } from "next/server";

import { toHttpResponse } from "@/lib/sandbox-response";

/** Company homepages, prerendered at build time. */
export function generateStaticParams() {
  return companies.map((company) => ({ domain: company.domain }));
}

export async function GET(_request: NextRequest, ctx: RouteContext<"/sandbox/sites/[domain]">) {
  const { domain } = await ctx.params;
  return toHttpResponse(siteResponse(domain, "/"));
}
