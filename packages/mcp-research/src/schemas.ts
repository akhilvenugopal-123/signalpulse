/**
 * The tools' contract: what each research tool accepts and returns. The MCP server validates
 * inputs against these before a tool runs, publishes them as JSON Schema in tools/list, and
 * checks every result's structuredContent against the output schema.
 */
import { z } from "zod";

const isoDate = z.iso.date();

const limit = (max: number, fallback: number) =>
  z.int().min(1).max(max).default(fallback).describe(`How many results to return (1-${max}).`);

// ---------------------------------------------------------------------------
// search_companies
// ---------------------------------------------------------------------------

export const searchCompaniesInput = z.object({
  query: z
    .string()
    .max(100)
    .optional()
    .describe('Keywords matched against company name, tagline and industry, e.g. "support desk".'),
  industry: z
    .string()
    .max(100)
    .optional()
    .describe('Industry contains this text, e.g. "B2B SaaS" or "fintech".'),
  country: z.string().max(60).optional().describe('Headquarters country, e.g. "India".'),
  fundingRound: z.string().max(40).optional().describe('Latest funding round, e.g. "Series A".'),
  fundedSince: isoDate
    .optional()
    .describe(
      "Only companies whose latest round was announced on or after this date (YYYY-MM-DD).",
    ),
  minEmployees: z.int().min(0).optional().describe("Smallest headcount to include."),
  maxEmployees: z.int().min(0).optional().describe("Largest headcount to include."),
  limit: limit(25, 10),
});

export const companyRow = z.object({
  name: z.string(),
  domain: z.string(),
  website: z.string().describe("Homepage URL; read it with fetch_page."),
  industry: z.string(),
  hq: z.string(),
  country: z.string(),
  employeeCount: z.int(),
  latestFunding: z.object({
    round: z.string(),
    amountUsd: z.number(),
    announcedOn: z.string(),
    leadInvestor: z.string(),
  }),
});

export const searchCompaniesOutput = z.object({
  asOf: z.string().describe("The date these results are current as of."),
  results: z.array(companyRow),
});

// ---------------------------------------------------------------------------
// find_hiring_signals
// ---------------------------------------------------------------------------

export const JOB_TEAMS = [
  "Frontend",
  "Backend",
  "Mobile",
  "Data",
  "Design",
  "Product",
  "Security",
  "Sales",
  "Operations",
] as const;

export const findHiringSignalsInput = z.object({
  team: z
    .enum(JOB_TEAMS)
    .optional()
    .describe('Department of the open roles, e.g. "Security" for compliance buying signals.'),
  skills: z
    .array(z.string().min(2).max(50))
    .max(10)
    .optional()
    .describe('Roles must mention at least one of these terms, e.g. ["soc 2", "iso 27001"].'),
  location: z
    .string()
    .max(60)
    .optional()
    .describe('Role location, company city or country, e.g. "India" or "Pune".'),
  postedSince: isoDate.optional().describe("Only roles posted on or after this date (YYYY-MM-DD)."),
  domain: z
    .string()
    .max(253)
    .optional()
    .describe('Restrict to one company, e.g. "supportbay.example".'),
  limit: limit(25, 10),
});

export const hiringSignalRow = z.object({
  company: z.string(),
  domain: z.string(),
  website: z.string(),
  careersUrl: z.string(),
  matchingRoles: z.int().describe("Roles that match the filters."),
  totalOpenRoles: z.int().describe("All open roles at the company."),
  skillsMentioned: z.array(z.string()).describe("Requested terms found in the matching roles."),
  latestPostedOn: z.string(),
  roles: z.array(
    z.object({
      title: z.string(),
      team: z.string(),
      location: z.string(),
      postedOn: z.string(),
      url: z.string(),
    }),
  ),
});

export const findHiringSignalsOutput = z.object({
  asOf: z.string(),
  results: z.array(hiringSignalRow),
});

// ---------------------------------------------------------------------------
// search_news
// ---------------------------------------------------------------------------

export const searchNewsInput = z.object({
  query: z
    .string()
    .min(2)
    .max(200)
    .describe('Keywords, e.g. "series a saas india" or "enterprise customer".'),
  limit: limit(10, 5),
});

export const newsRow = z.object({
  title: z.string(),
  url: z.string(),
  snippet: z.string(),
  publishedOn: z.string(),
  source: z.string(),
});

export const searchNewsOutput = z.object({
  asOf: z.string(),
  results: z.array(newsRow),
});

// ---------------------------------------------------------------------------
// fetch_page
// ---------------------------------------------------------------------------

export const fetchPageInput = z.object({
  url: z
    .string()
    .min(1)
    .max(2048)
    .describe(
      'Page to read: a URL from another tool\'s results, or a company page such as "https://supportbay.example/security".',
    ),
  maxChars: z
    .int()
    .min(500)
    .max(20_000)
    .default(8_000)
    .describe("Cut the page text off after this many characters."),
});

// Unknown fields are left out rather than null: zod writes nullable strings as
// `type: ["string", "null"]`, which some clients (Gemini function declarations) reject.
export const fetchPageOutput = z.object({
  url: z.string().describe("The URL that was read. Cite this as the source."),
  status: z.int(),
  title: z.string().optional(),
  description: z.string().optional(),
  publishedOn: z.string().optional().describe("Publication date, for articles and posts."),
  text: z.string().describe("The page content as plain text, headings marked with #."),
  truncated: z.boolean(),
  links: z.array(z.object({ text: z.string(), url: z.string() })),
  hiddenContent: z
    .object({
      passages: z.int(),
      reasons: z.array(z.string()),
    })
    .optional()
    .describe(
      "Text on the page that a human can't see (CSS-hidden, off-screen, same colour as the " +
        "background) was removed and is not included. A common sign of prompt injection.",
    ),
});

// ---------------------------------------------------------------------------
// detect_tech_stack
// ---------------------------------------------------------------------------

export const detectTechStackInput = z.object({
  url: z
    .string()
    .min(1)
    .max(2048)
    .describe('Usually the company homepage, e.g. "https://supportbay.example".'),
});

export const TECH_CATEGORIES = ["framework", "analytics", "support", "hosting", "cdn"] as const;

export const technology = z.object({
  id: z.string(),
  name: z.string(),
  category: z.enum(TECH_CATEGORIES),
  evidence: z.string().describe("What in the page or its headers gave it away."),
});

export const detectTechStackOutput = z.object({
  url: z.string(),
  technologies: z.array(technology),
});

// ---------------------------------------------------------------------------

export type SearchCompaniesInput = z.output<typeof searchCompaniesInput>;
export type CompanyRow = z.output<typeof companyRow>;
export type FindHiringSignalsInput = z.output<typeof findHiringSignalsInput>;
export type HiringSignalRow = z.output<typeof hiringSignalRow>;
export type SearchNewsInput = z.output<typeof searchNewsInput>;
export type NewsRow = z.output<typeof newsRow>;
export type FetchPageOutput = z.output<typeof fetchPageOutput>;
export type Technology = z.output<typeof technology>;
