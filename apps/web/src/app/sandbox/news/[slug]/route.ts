/**
 * Renders a fake news article from "The Sandbox Ledger", e.g. /sandbox/news/supportbay-series-a.
 * Not a React page: it returns the plain HTML built by newsResponse in
 * packages/sandbox/src/render.ts.
 */
import { newsArticles, newsResponse } from "@signalpulse/sandbox";
import type { NextRequest } from "next/server";

import { toHttpResponse } from "@/lib/sandbox-response";

export function generateStaticParams() {
  return newsArticles.map((article) => ({ slug: article.slug }));
}

export async function GET(_request: NextRequest, ctx: RouteContext<"/sandbox/news/[slug]">) {
  const { slug } = await ctx.params;
  return toHttpResponse(newsResponse(slug));
}
