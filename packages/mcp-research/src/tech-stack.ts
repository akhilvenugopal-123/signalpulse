/**
 * Rule-based tech-stack detection, the way tools like Wappalyzer work: look for markers each
 * technology leaves in the HTML or the response headers. Plain code, no LLM: the same page
 * always gives the same answer, and every result says what gave it away.
 */
import type { HTMLElement } from "node-html-parser";

import type { Technology } from "./schemas";

interface Page {
  root: HTMLElement;
  /** Header names in lower case. */
  headers: Record<string, string>;
  scriptSources: string[];
}

interface Rule extends Omit<Technology, "evidence"> {
  /** Returns the evidence when the technology is present, otherwise null. */
  detect: (page: Page) => string | null;
}

const header = (name: string, pattern?: RegExp) => (page: Page) => {
  const value = page.headers[name];
  if (value === undefined || (pattern && !pattern.test(value))) return null;
  return `response header ${name}: ${value}`;
};

const element = (selector: string, label: string) => (page: Page) =>
  page.root.querySelector(selector) ? label : null;

const scriptFrom = (host: string) => (page: Page) => {
  const src = page.scriptSources.find((s) => {
    try {
      return new URL(s).hostname === host;
    } catch {
      return false;
    }
  });
  return src ? `script loaded from ${src}` : null;
};

const firstOf =
  (...checks: ((page: Page) => string | null)[]) =>
  (page: Page) => {
    for (const check of checks) {
      const evidence = check(page);
      if (evidence) return evidence;
    }
    return null;
  };

export const RULES: Rule[] = [
  {
    id: "nextjs",
    name: "Next.js",
    category: "framework",
    detect: firstOf(
      header("x-powered-by", /next\.js/i),
      element("script#__NEXT_DATA__", '<script id="__NEXT_DATA__"> in the page'),
      element("#__next", '<div id="__next"> app root'),
    ),
  },
  {
    id: "nuxt",
    name: "Nuxt",
    category: "framework",
    detect: firstOf(
      header("x-powered-by", /nuxt/i),
      element("script#__NUXT_DATA__", '<script id="__NUXT_DATA__"> in the page'),
      element("#__nuxt", '<div id="__nuxt"> app root'),
    ),
  },
  {
    id: "react",
    name: "React",
    category: "framework",
    detect: element("[data-reactroot]", "data-reactroot attribute on the app root"),
  },
  {
    id: "vue",
    name: "Vue.js",
    category: "framework",
    detect: element("[data-v-app]", "data-v-app attribute on the app root"),
  },
  {
    id: "segment",
    name: "Segment",
    category: "analytics",
    detect: scriptFrom("cdn.segment.com"),
  },
  {
    id: "intercom",
    name: "Intercom",
    category: "support",
    detect: scriptFrom("widget.intercom.io"),
  },
  { id: "aws", name: "AWS (CloudFront)", category: "hosting", detect: header("x-amz-cf-id") },
  {
    id: "gcp",
    name: "Google Cloud",
    category: "hosting",
    detect: header("x-cloud-trace-context"),
  },
  { id: "azure", name: "Microsoft Azure", category: "hosting", detect: header("x-azure-ref") },
  { id: "cloudflare", name: "Cloudflare", category: "cdn", detect: header("cf-ray") },
];

export function detectTechnologies(
  root: HTMLElement,
  headers: Record<string, string>,
): Technology[] {
  const page: Page = {
    root,
    headers: Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v])),
    scriptSources: root
      .querySelectorAll("script[src]")
      .map((script) => script.getAttribute("src") ?? ""),
  };

  return RULES.flatMap(({ detect, ...tech }) => {
    const evidence = detect(page);
    return evidence ? [{ ...tech, evidence }] : [];
  });
}
