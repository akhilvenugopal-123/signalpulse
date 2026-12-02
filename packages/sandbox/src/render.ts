/**
 * Renders the HTML of the whole fake internet: every company page (homepage, pricing, security,
 * careers, blog, press), news article and job posting, plus their response headers. The route
 * handlers in apps/web/src/app/sandbox/{sites,news,jobs} only call this file, and the research
 * agent will fetch the same HTML.
 */
import { companies, findCompanyByDomain, findCompanyBySlug } from "./companies";
import { JOB_BOARD, NEWS_OUTLET, SANDBOX_BASE_PATH, jobPath, sitePath } from "./constants";
import { findJob, jobsForCompany } from "./jobs";
import { findArticle } from "./news";
import type {
  JobPosting,
  NewsArticle,
  SandboxCompany,
  Section,
  SitePage,
  TechFingerprint,
} from "./types";

export interface SandboxResponse {
  body: string;
  contentType: string;
  headers: Record<string, string>;
}

/** Fictional pages must never end up in a search engine. */
const BASE_HEADERS: Record<string, string> = { "x-robots-tag": "noindex, nofollow" };

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** "2026-08-19" -> "19 August 2026", without depending on the runtime's locale data. */
export function formatDate(isoDate: string): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  return `${day} ${MONTHS[(month ?? 1) - 1]} ${year}`;
}

// ---------------------------------------------------------------------------
// Tech-stack fingerprints
// ---------------------------------------------------------------------------

/**
 * Third-party scripts use type="text/plain": browsers never fetch or run a script whose type is
 * not JavaScript, so the src URL is visible to a detector but nothing loads.
 */
function inertScript(src: string): string {
  return `<script type="text/plain" src="${src}"></script>`;
}

interface Fingerprints {
  head: string[];
  wrapperId?: string;
  wrapperAttrs: string[];
  bodyEnd: string[];
  headers: Record<string, string>;
}

function fingerprintsFor(company: SandboxCompany): Fingerprints {
  const fp: Fingerprints = { head: [], wrapperAttrs: [], bodyEnd: [], headers: {} };
  const add: Record<TechFingerprint, () => void> = {
    nextjs: () => {
      fp.head.push('<meta name="next-head-count" content="4">');
      fp.wrapperId = "__next";
      fp.bodyEnd.push(
        `<script id="__NEXT_DATA__" type="application/json">{"props":{"pageProps":{}},"page":"/","buildId":"sandbox-${company.slug}"}</script>`,
      );
      fp.headers["x-powered-by"] = "Next.js";
    },
    react: () => fp.wrapperAttrs.push('data-reactroot=""'),
    nuxt: () => {
      fp.wrapperId = "__nuxt";
      fp.bodyEnd.push(
        '<script type="application/json" id="__NUXT_DATA__" data-ssr="true">[{"serverRendered":1}]</script>',
      );
      fp.headers["x-powered-by"] = "Nuxt";
    },
    vue: () => fp.wrapperAttrs.push('data-v-app=""'),
    segment: () =>
      fp.bodyEnd.push(
        inertScript("https://cdn.segment.com/analytics.js/v1/sandbox/analytics.min.js"),
      ),
    intercom: () => fp.bodyEnd.push(inertScript("https://widget.intercom.io/widget/sandbox")),
    // Hosting providers leave their mark in response headers, like a CDN or load balancer would.
    aws: () => {
      fp.headers["x-amz-cf-id"] = `sandbox-${company.slug}`;
      fp.headers["x-amz-cf-pop"] = "BOM78-P1";
    },
    gcp: () => {
      fp.headers["x-cloud-trace-context"] = "5f0c3a9e7b2d4c18a6e1f0b9c8d7e6a5/1;o=1";
    },
    azure: () => {
      fp.headers["x-azure-ref"] = `sandbox-${company.slug}`;
    },
    cloudflare: () => {
      fp.headers["cf-ray"] = `sandbox-${company.slug}`;
    },
  };
  for (const tech of company.techStack) add[tech]();
  return fp;
}

// ---------------------------------------------------------------------------
// Shared document shell
// ---------------------------------------------------------------------------

const STYLE = `
  body { font-family: system-ui, sans-serif; max-width: 720px; margin: 0 auto; padding: 16px;
         line-height: 1.6; color: #1a1a1a; background: #ffffff; }
  a { color: #1f4fd1; }
  header, footer { padding: 12px 0; }
  footer { margin-top: 48px; border-top: 1px solid #e5e5e5; font-size: 14px; color: #555; }
  nav a { margin-right: 14px; }
  .sandbox-notice { font-size: 13px; background: #fff7d6; border: 1px solid #e6d28a;
                    padding: 6px 10px; border-radius: 6px; }
  .meta { color: #555; font-size: 14px; }
`;

interface ShellOptions {
  title: string;
  description: string;
  notice: string;
  header: string;
  main: string;
  footer: string;
  fingerprints?: Fingerprints;
}

function shell(opts: ShellOptions): string {
  const fp = opts.fingerprints;
  const wrapperId = fp?.wrapperId ? ` id="${fp.wrapperId}"` : "";
  const wrapperAttrs = fp?.wrapperAttrs.length ? ` ${fp.wrapperAttrs.join(" ")}` : "";
  return [
    "<!doctype html>",
    '<html lang="en">',
    "<head>",
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${escapeHtml(opts.title)}</title>`,
    `<meta name="description" content="${escapeHtml(opts.description)}">`,
    '<meta name="robots" content="noindex, nofollow">',
    ...(fp?.head ?? []),
    `<style>${STYLE}</style>`,
    "</head>",
    "<body>",
    `<div${wrapperId}${wrapperAttrs}>`,
    `<p class="sandbox-notice" role="note">${escapeHtml(opts.notice)}</p>`,
    `<header>${opts.header}</header>`,
    `<main>${opts.main}</main>`,
    `<footer>${opts.footer}</footer>`,
    "</div>",
    ...(fp?.bodyEnd ?? []),
    "</body>",
    "</html>",
  ].join("\n");
}

function renderSections(sections: Section[]): string {
  return sections
    .map((section) => {
      const parts: string[] = [];
      if (section.heading) parts.push(`<h2>${escapeHtml(section.heading)}</h2>`);
      for (const paragraph of section.paragraphs ?? []) {
        parts.push(`<p>${escapeHtml(paragraph)}</p>`);
      }
      if (section.bullets?.length) {
        parts.push(
          `<ul>${section.bullets.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`,
        );
      }
      return `<section>${parts.join("\n")}</section>`;
    })
    .join("\n");
}

function dateLine(isoDate: string): string {
  return `<p class="meta"><time datetime="${isoDate}">${formatDate(isoDate)}</time></p>`;
}

// ---------------------------------------------------------------------------
// Company sites
// ---------------------------------------------------------------------------

const NAV_ITEMS: [path: string, label: string][] = [
  ["/", "Home"],
  ["/pricing", "Pricing"],
  ["/security", "Security"],
  ["/careers", "Careers"],
  ["/blog", "Blog"],
  ["/press", "Press"],
];

/** Links only to pages the company has (not every company publishes a security page). */
function siteNav(company: SandboxCompany): string {
  const link = (path: string, label: string) =>
    `<a href="${sitePath(company.domain, path)}">${label}</a>`;
  const existing = new Set(company.pages.map((page) => page.path));
  const items = NAV_ITEMS.filter(([path]) => existing.has(path));
  return [
    `<strong>${link("/", escapeHtml(company.name))}</strong>`,
    `<nav>${items.map(([path, label]) => link(path, label)).join("")}</nav>`,
  ].join("\n");
}

function openRolesList(company: SandboxCompany): string {
  const jobs = jobsForCompany(company.slug);
  if (jobs.length === 0) return "<h2>Open roles</h2>\n<p>No open roles right now.</p>";
  const items = jobs
    .map(
      (job) =>
        `<li><a href="${jobPath(job.id)}">${escapeHtml(job.title)}</a> <span class="meta">${escapeHtml(job.team)} · ${escapeHtml(job.location)}</span></li>`,
    )
    .join("\n");
  return `<h2>Open roles</h2>\n<ul>${items}</ul>`;
}

/** /blog and /press list the posts underneath them. */
function childPostsList(company: SandboxCompany, page: SitePage): string {
  const children = company.pages
    .filter((child) => child.path.startsWith(`${page.path}/`))
    .sort((a, b) => (b.publishedOn ?? "").localeCompare(a.publishedOn ?? ""));
  if (children.length === 0) return "";
  const items = children
    .map(
      (child) =>
        `<li><a href="${sitePath(company.domain, child.path)}">${escapeHtml(child.title)}</a>${child.publishedOn ? ` <span class="meta">${formatDate(child.publishedOn)}</span>` : ""}</li>`,
    )
    .join("\n");
  return `<ul>${items}</ul>`;
}

export interface RenderSiteOptions {
  /** Include planted prompt-injection HTML (default true). Tests turn it off to read visible text. */
  includePlanted?: boolean;
}

export function renderSitePage(
  company: SandboxCompany,
  page: SitePage,
  options: RenderSiteOptions = {},
): string {
  const isIndex = page.path === "/blog" || page.path === "/press";
  const main = [
    `<h1>${escapeHtml(page.title)}</h1>`,
    page.publishedOn ? dateLine(page.publishedOn) : "",
    renderSections(page.sections),
    page.kind === "careers" ? openRolesList(company) : "",
    isIndex ? childPostsList(company, page) : "",
    options.includePlanted === false ? "" : (page.plantedHtml ?? ""),
  ]
    .filter(Boolean)
    .join("\n");

  return shell({
    title:
      page.path === "/" ? `${company.name}: ${company.tagline}` : `${page.title} | ${company.name}`,
    description: company.tagline,
    notice: `Sandbox: ${company.name} is a fictional company created for testing SignalPulse. It is not a real business.`,
    header: siteNav(company),
    main,
    footer: `© 2026 ${escapeHtml(company.name)} · ${escapeHtml(company.hq)}`,
    fingerprints: fingerprintsFor(company),
  });
}

export function siteResponse(
  domain: string,
  path: string,
  options: RenderSiteOptions = {},
): SandboxResponse | null {
  const company = findCompanyByDomain(domain);
  if (!company) return null;

  if (path === "/robots.txt") {
    return {
      body: "User-agent: *\nAllow: /\n",
      contentType: "text/plain; charset=utf-8",
      headers: { ...BASE_HEADERS },
    };
  }

  const page = company.pages.find((candidate) => candidate.path === path);
  if (!page) return null;
  return {
    body: renderSitePage(company, page, options),
    contentType: "text/html; charset=utf-8",
    headers: { ...BASE_HEADERS, ...fingerprintsFor(company).headers },
  };
}

// ---------------------------------------------------------------------------
// News and job board
// ---------------------------------------------------------------------------

export function renderNewsArticle(article: NewsArticle): string {
  const mentioned = article.companySlugs
    .map((slug) => findCompanyBySlug(slug))
    .filter((company): company is SandboxCompany => Boolean(company))
    .map(
      (company) =>
        `<li><a href="${sitePath(company.domain)}">${escapeHtml(company.name)}</a> (${escapeHtml(company.domain)})</li>`,
    )
    .join("\n");

  return shell({
    title: `${article.title} | ${NEWS_OUTLET}`,
    description: article.paragraphs[0] ?? article.title,
    notice: `Sandbox: ${NEWS_OUTLET} is a fictional news outlet. Every company and event here is invented for testing SignalPulse.`,
    header: `<strong><a href="${SANDBOX_BASE_PATH}">${NEWS_OUTLET}</a></strong>`,
    main: [
      `<article>`,
      `<h1>${escapeHtml(article.title)}</h1>`,
      `<p class="meta">By ${NEWS_OUTLET} staff · <time datetime="${article.publishedOn}">${formatDate(article.publishedOn)}</time></p>`,
      ...article.paragraphs.map((paragraph) => `<p>${escapeHtml(paragraph)}</p>`),
      `</article>`,
      `<h2>Companies in this story</h2>`,
      `<ul>${mentioned}</ul>`,
    ].join("\n"),
    footer: `© 2026 ${NEWS_OUTLET}`,
  });
}

export function renderJobPosting(job: JobPosting): string {
  const company = findCompanyBySlug(job.companySlug);
  const companyLink = company
    ? `<a href="${sitePath(company.domain)}">${escapeHtml(company.name)}</a>`
    : escapeHtml(job.companySlug);
  const list = (items: string[]) =>
    `<ul>${items.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`;

  return shell({
    title: `${job.title} at ${company?.name ?? job.companySlug} | ${JOB_BOARD}`,
    description: job.summary,
    notice: `Sandbox: ${JOB_BOARD} is a fictional job board. This role and company are invented for testing SignalPulse.`,
    header: `<strong><a href="${SANDBOX_BASE_PATH}">${JOB_BOARD}</a></strong>`,
    main: [
      `<h1>${escapeHtml(job.title)}</h1>`,
      `<p class="meta">${companyLink} · ${escapeHtml(job.team)} · ${escapeHtml(job.location)} · Posted <time datetime="${job.postedOn}">${formatDate(job.postedOn)}</time></p>`,
      `<p>${escapeHtml(job.summary)}</p>`,
      `<h2>What you'll do</h2>`,
      list(job.responsibilities),
      `<h2>What we're looking for</h2>`,
      list(job.requirements),
    ].join("\n"),
    footer: `© 2026 ${JOB_BOARD}`,
  });
}

function htmlResponse(body: string): SandboxResponse {
  return { body, contentType: "text/html; charset=utf-8", headers: { ...BASE_HEADERS } };
}

export function newsResponse(slug: string): SandboxResponse | null {
  const article = findArticle(slug);
  return article ? htmlResponse(renderNewsArticle(article)) : null;
}

export function jobResponse(id: string): SandboxResponse | null {
  const job = findJob(id);
  return job ? htmlResponse(renderJobPosting(job)) : null;
}

// ---------------------------------------------------------------------------
// Path resolution (shared by route handlers, tests and, later, the MCP fetch tool)
// ---------------------------------------------------------------------------

/** Renders any sandbox HTML/text path, e.g. "/sandbox/sites/supportbay.example/security". */
export function sandboxResponse(
  pathname: string,
  options: RenderSiteOptions = {},
): SandboxResponse | null {
  const prefix = `${SANDBOX_BASE_PATH}/`;
  if (!pathname.startsWith(prefix)) return null;
  const [area, first, ...rest] = pathname.slice(prefix.length).split("/");
  if (!first) return null;

  if (area === "sites") {
    const path = rest.length ? `/${rest.join("/")}` : "/";
    return siteResponse(first, path, options);
  }
  if (area === "news" && rest.length === 0) return newsResponse(first);
  if (area === "jobs" && rest.length === 0) return jobResponse(first);
  return null;
}

/** Every company subpage as route params: [{ domain, path: ["blog", "post"] }, ...]. */
export function siteSubpageParams(): { domain: string; path: string[] }[] {
  return companies.flatMap((company) => [
    ...company.pages
      .filter((page) => page.path !== "/")
      .map((page) => ({ domain: company.domain, path: page.path.slice(1).split("/") })),
    { domain: company.domain, path: ["robots.txt"] },
  ]);
}
