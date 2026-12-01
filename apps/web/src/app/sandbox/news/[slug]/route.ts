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
