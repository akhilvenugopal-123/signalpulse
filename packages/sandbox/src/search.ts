/**
 * Sandbox versions of the data sources a lead-generation tool queries:
 *
 * - searchCompanies:      firmographic search ("B2B SaaS in India, funded since May, 30+ people")
 * - searchHiringSignals:  who is hiring for a team, aggregated per company
 * - searchNews:           funding and company news by keyword
 *
 * Like their real counterparts, these are leads, not proof. The research agent still verifies
 * every claim against the company's own pages before it becomes a signal.
 */
import { companies, findCompanyBySlug } from "./companies";
import { NEWS_OUTLET, jobPath, newsPath, sitePath } from "./constants";
import { jobPostings, jobsForCompany } from "./jobs";
import { newsArticles } from "./news";
import type {
  CompanySearchResult,
  HiringSignal,
  JobPosting,
  JobTeam,
  SandboxCompany,
  SearchResult,
} from "./types";

const STOPWORDS = new Set([
  "a",
  "an",
  "and",
  "are",
  "as",
  "at",
  "be",
  "by",
  "for",
  "from",
  "in",
  "is",
  "it",
  "its",
  "of",
  "on",
  "or",
  "that",
  "the",
  "this",
  "to",
  "with",
]);

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length > 1 && !STOPWORDS.has(token));
}

/** "Next.js" -> " next js ", so skills match on word boundaries ("react" won't match "reactive"). */
function normalizeWords(text: string): string {
  return ` ${text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()} `;
}

function includesInsensitive(haystack: string, needle: string): boolean {
  return haystack.toLowerCase().includes(needle.toLowerCase());
}

// ---------------------------------------------------------------------------
// News search
// ---------------------------------------------------------------------------

interface Scored<T> {
  item: T;
  matched: number;
  score: number;
}

/** Title matches count three times as much as body matches. */
function score(queryTokens: string[], title: string, body: string): Omit<Scored<never>, "item"> {
  const titleTokens = tokenize(title);
  const bodyTokens = tokenize(body);
  let matched = 0;
  let total = 0;
  for (const token of new Set(queryTokens)) {
    const hits =
      3 * titleTokens.filter((t) => t === token).length +
      bodyTokens.filter((t) => t === token).length;
    if (hits > 0) matched += 1;
    total += hits;
  }
  return { matched, score: total };
}

function bestSnippet(queryTokens: string[], paragraphs: string[], maxLength = 220): string {
  const sentences = paragraphs.flatMap((p) => p.split(/(?<=[.!?])\s+/));
  let best = sentences[0] ?? "";
  let bestMatches = -1;
  for (const sentence of sentences) {
    const tokens = new Set(tokenize(sentence));
    const matches = queryTokens.filter((token) => tokens.has(token)).length;
    if (matches > bestMatches) {
      best = sentence;
      bestMatches = matches;
    }
  }
  return best.length > maxLength ? `${best.slice(0, maxLength - 1)}…` : best;
}

/** Keyword search over funding and company news, shaped like a search API result list. */
export function searchNews(query: string, limit = 10): SearchResult[] {
  const queryTokens = tokenize(query);
  if (queryTokens.length === 0) return [];

  return newsArticles
    .map((article) => ({
      item: article,
      ...score(queryTokens, article.title, article.paragraphs.join(" ")),
    }))
    .filter((entry) => entry.score > 0)
    .sort(
      (a, b) =>
        b.matched - a.matched ||
        b.score - a.score ||
        b.item.publishedOn.localeCompare(a.item.publishedOn),
    )
    .slice(0, limit)
    .map(({ item: article }) => ({
      title: article.title,
      url: newsPath(article.slug),
      snippet: bestSnippet(queryTokens, article.paragraphs),
      publishedOn: article.publishedOn,
      source: NEWS_OUTLET,
    }));
}

// ---------------------------------------------------------------------------
// Company (firmographic) search
// ---------------------------------------------------------------------------

export interface CompanySearchFilters {
  /** Keyword over name, tagline and industry, e.g. "support". */
  q?: string;
  /** Substring of the industry, e.g. "fintech". */
  industry?: string;
  country?: string;
  /** Latest round, e.g. "Series A". */
  fundingRound?: string;
  /** Latest round announced on or after this ISO date. */
  fundedSince?: string;
  minEmployees?: number;
  maxEmployees?: number;
  limit?: number;
}

function toCompanyResult(company: SandboxCompany): CompanySearchResult {
  const { round, amountUsd, announcedOn, leadInvestor } = company.latestFunding;
  return {
    name: company.name,
    domain: company.domain,
    website: sitePath(company.domain),
    industry: company.industry,
    hq: company.hq,
    country: company.country,
    employeeCount: company.employeeCount,
    latestFunding: { round, amountUsd, announcedOn, leadInvestor },
  };
}

/** Finds companies by firmographics and funding. Most recently funded first. */
export function searchCompanies(filters: CompanySearchFilters = {}): CompanySearchResult[] {
  const queryTokens = tokenize(filters.q ?? "");

  return companies
    .filter((company) => {
      const funding = company.latestFunding;
      if (filters.industry && !includesInsensitive(company.industry, filters.industry))
        return false;
      if (filters.country && !includesInsensitive(company.country, filters.country)) return false;
      if (
        filters.fundingRound &&
        funding.round.toLowerCase() !== filters.fundingRound.toLowerCase()
      )
        return false;
      if (filters.fundedSince && funding.announcedOn < filters.fundedSince) return false;
      if (filters.minEmployees !== undefined && company.employeeCount < filters.minEmployees)
        return false;
      if (filters.maxEmployees !== undefined && company.employeeCount > filters.maxEmployees)
        return false;
      if (queryTokens.length > 0) {
        const text = new Set(tokenize(`${company.name} ${company.tagline} ${company.industry}`));
        if (!queryTokens.some((token) => text.has(token))) return false;
      }
      return true;
    })
    .sort((a, b) => b.latestFunding.announcedOn.localeCompare(a.latestFunding.announcedOn))
    .slice(0, filters.limit ?? 25)
    .map(toCompanyResult);
}

// ---------------------------------------------------------------------------
// Hiring signals
// ---------------------------------------------------------------------------

export interface HiringSignalFilters {
  /** Department that signals a buying need, e.g. "Security". */
  team?: JobTeam;
  /** Any of these terms must appear in the role, e.g. ["soc 2", "iso 27001"]. */
  skills?: string[];
  /** Matches the role's location, the company's HQ or its country, e.g. "India" or "Pune". */
  location?: string;
  /** Only roles posted on or after this ISO date. */
  postedSince?: string;
  /** Restrict to one company, e.g. "supportbay.example". */
  domain?: string;
  limit?: number;
}

function roleText(job: JobPosting): string {
  return normalizeWords(
    [job.title, job.summary, ...job.responsibilities, ...job.requirements].join(" "),
  );
}

/** Which companies are hiring for a team, with matching roles grouped per company. */
export function searchHiringSignals(filters: HiringSignalFilters = {}): HiringSignal[] {
  const skills = (filters.skills ?? []).map((skill) => skill.trim()).filter(Boolean);

  const matches = jobPostings.filter((job) => {
    const company = findCompanyBySlug(job.companySlug);
    if (!company) return false;
    if (filters.domain && company.domain !== filters.domain) return false;
    if (filters.team && job.team !== filters.team) return false;
    if (filters.postedSince && job.postedOn < filters.postedSince) return false;
    if (filters.location) {
      const where = `${job.location} ${company.hq} ${company.country}`;
      if (!includesInsensitive(where, filters.location)) return false;
    }
    if (skills.length > 0) {
      const text = roleText(job);
      if (!skills.some((skill) => text.includes(normalizeWords(skill)))) return false;
    }
    return true;
  });

  const byCompany = new Map<string, JobPosting[]>();
  for (const job of matches) {
    byCompany.set(job.companySlug, [...(byCompany.get(job.companySlug) ?? []), job]);
  }

  return [...byCompany.entries()]
    .map(([slug, roles]): HiringSignal => {
      const company = findCompanyBySlug(slug)!;
      const sorted = [...roles].sort((a, b) => b.postedOn.localeCompare(a.postedOn));
      return {
        company: company.name,
        domain: company.domain,
        website: sitePath(company.domain),
        careersUrl: sitePath(company.domain, "/careers"),
        matchingRoles: roles.length,
        totalOpenRoles: jobsForCompany(slug).length,
        skillsMentioned: skills.filter((skill) =>
          roles.some((job) => roleText(job).includes(normalizeWords(skill))),
        ),
        latestPostedOn: sorted[0]!.postedOn,
        roles: sorted.map((job) => ({
          title: job.title,
          team: job.team,
          location: job.location,
          postedOn: job.postedOn,
          url: jobPath(job.id),
        })),
      };
    })
    .sort(
      (a, b) =>
        b.matchingRoles - a.matchingRoles || b.latestPostedOn.localeCompare(a.latestPostedOn),
    )
    .slice(0, filters.limit ?? 25);
}
