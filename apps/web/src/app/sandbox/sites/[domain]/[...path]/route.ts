/**
 * Renders every other page of a fake company site, e.g. /sandbox/sites/supportbay.example/pricing
 * (also /security, /careers, /blog/..., /press/... and robots.txt). Not a React page: it returns
 * the plain HTML built by siteResponse in packages/sandbox/src/render.ts.
 */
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
