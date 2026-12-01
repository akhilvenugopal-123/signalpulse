import { siteResponse, siteSubpageParams } from "@signalpulse/sandbox";
import type { NextRequest } from "next/server";

import { toHttpResponse } from "@/lib/sandbox-response";

/** Every company subpage (careers, blog, press, robots.txt), prerendered at build time. */
export function generateStaticParams() {
  return siteSubpageParams();
}

export async function GET(
  _request: NextRequest,
  ctx: RouteContext<"/sandbox/sites/[domain]/[...path]">,
) {
  const { domain, path } = await ctx.params;
  return toHttpResponse(siteResponse(domain, `/${path.join("/")}`));
}
