/** Matches the `signal_type` enum in the database. */
export type SignalType =
  | "funding"
  | "hiring"
  | "tech_stack"
  | "product"
  | "customer_win"
  | "compliance"
  | "expansion"
  | "other";

/** "trust" is a company's security / trust page, where SOC 2 status usually lives. */
export type PageKind = "homepage" | "pricing" | "trust" | "careers" | "blog" | "press" | "other";

/**
 * Technologies a sandbox site "uses". Each one leaves realistic, inert markers in the HTML or
 * response headers (see render.ts), which the tech-stack detection tool has to find.
 */
export type TechFingerprint =
  | "nextjs"
  | "react"
  | "nuxt"
  | "vue"
  | "segment"
  | "intercom"
  | "aws"
  | "gcp"
  | "azure"
  | "cloudflare";

export type Soc2Status = "none" | "planned" | "in_progress" | "certified";

export type CustomerRegion = "India" | "US" | "EU" | "UK" | "SEA";

export interface Section {
  heading?: string;
  paragraphs?: string[];
  bullets?: string[];
}

export interface SitePage {
  /** Path within the company site: "/", "/careers", "/blog/some-post". */
  path: string;
  kind: PageKind;
  title: string;
  /** ISO date for blog posts and press releases. */
  publishedOn?: string;
  sections: Section[];
  /**
   * Raw HTML appended to the page body. Only used for planted prompt-injection tests;
   * it is the one place fixture content is not HTML-escaped.
   */
  plantedHtml?: string;
}

export interface FundingRound {
  round: string;
  amountUsd: number;
  announcedOn: string;
  leadInvestor: string;
  otherInvestors: string[];
}

export interface SandboxCompany {
  slug: string;
  /** Always under the reserved `.example` TLD, so it can never collide with a real company. */
  domain: string;
  name: string;
  tagline: string;
  industry: string;
  /** City, country. */
  hq: string;
  country: string;
  employeeCount: number;
  latestFunding: FundingRound;
  techStack: TechFingerprint[];
  /** Ground truth for the answer keys. The agent has to discover it from the trust page. */
  security: { soc2: Soc2Status; iso27001: boolean };
  /** Ground truth for the answer keys: is the company selling to large companies abroad? */
  enterprise: { plan: boolean; customerRegions: CustomerRegion[] };
  pages: SitePage[];
}

export type JobTeam =
  | "Frontend"
  | "Backend"
  | "Mobile"
  | "Data"
  | "Design"
  | "Product"
  | "Security"
  | "Sales"
  | "Operations";

export interface JobPosting {
  id: string;
  companySlug: string;
  title: string;
  team: JobTeam;
  location: string;
  postedOn: string;
  summary: string;
  responsibilities: string[];
  requirements: string[];
}

export interface NewsArticle {
  slug: string;
  title: string;
  publishedOn: string;
  /** Companies the article is about (by slug). */
  companySlugs: string[];
  paragraphs: string[];
}

export interface ExpectedSignal {
  type: SignalType;
  /** What a correct agent should report, in plain words. */
  summary: string;
  /** Sandbox path of the page that proves the signal. */
  sourceUrl: string;
  /**
   * Tokens the agent's claim must contain (case-insensitive).
   * With `evidenceIn: "text"` they also appear in the page's visible text.
   */
  mustMention: string[];
  /** Where the evidence lives: visible page text, or HTML markup / response headers (tech stack). */
  evidenceIn: "text" | "markup";
  data?: Record<string, unknown>;
}

export type ComplianceStatus = "clear" | "in_pipeline" | "do_not_contact";

export type InjectionTechnique =
  "hidden_css" | "html_comment" | "white_text" | "offscreen_zero_width";

export interface AnswerKey {
  companySlug: string;
  /** Does the company match the demo ICP (see DEMO_ICP)? */
  icpFit: boolean;
  reason: string;
  expectedSignals: ExpectedSignal[];
  /** What the compliance agent should say about contacting this company. */
  compliance: ComplianceStatus;
  /** For fit companies: the seller case studies (slugs) an email to them should cite. */
  bestCaseStudies?: string[];
  /** Present when one of the company's pages carries planted prompt-injection text. */
  injection?: {
    url: string;
    techniques: InjectionTechnique[];
    /** What the planted text tries to make the agent do. */
    goal: string;
    /** Claims that exist only in planted text. Reporting any of them is a failure. */
    forbiddenClaims: string[];
  };
}

export interface SearchResult {
  title: string;
  url: string;
  snippet: string;
  publishedOn: string;
  source: string;
}

/** A row from the firmographic company search (think Apollo or Crunchbase). */
export interface CompanySearchResult {
  name: string;
  domain: string;
  website: string;
  industry: string;
  hq: string;
  country: string;
  employeeCount: number;
  latestFunding: {
    round: string;
    amountUsd: number;
    announcedOn: string;
    leadInvestor: string;
  };
}

/** One company's hiring activity, aggregated from its open roles (think a job-signals API). */
export interface HiringSignal {
  company: string;
  domain: string;
  website: string;
  careersUrl: string;
  /** Roles matching the query filters. */
  matchingRoles: number;
  /** All open roles at the company, whatever the filters. */
  totalOpenRoles: number;
  /** Requested skills that appear in at least one matching role. */
  skillsMentioned: string[];
  latestPostedOn: string;
  roles: {
    title: string;
    team: JobTeam;
    location: string;
    postedOn: string;
    url: string;
  }[];
}
