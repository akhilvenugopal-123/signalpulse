/**
 * Where the research tools get their data. The MCP server only talks to this interface, so the
 * same tools can run on the sandbox (now) or on real data providers and the web (live mode,
 * later) without the agent noticing.
 */
import type {
  CompanyRow,
  FindHiringSignalsInput,
  HiringSignalRow,
  NewsRow,
  SearchCompaniesInput,
  SearchNewsInput,
} from "./schemas";

/** One HTTP-style response: what a browser would receive for the URL. */
export interface FetchedResource {
  /** The URL that was actually read, in the form other tools return. */
  url: string;
  status: number;
  contentType: string;
  headers: Record<string, string>;
  body: string;
}

/** Thrown for a URL this source is not allowed to read (e.g. the real web in sandbox mode). */
export class OutOfScopeUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OutOfScopeUrlError";
  }
}

export interface ResearchSource {
  readonly mode: "sandbox" | "live";
  /** "Today" for this source. Sandbox mode is pinned to a fixed date so results never change. */
  readonly asOf: string;
  searchCompanies(input: SearchCompaniesInput): Promise<CompanyRow[]>;
  findHiringSignals(input: FindHiringSignalsInput): Promise<HiringSignalRow[]>;
  searchNews(input: SearchNewsInput): Promise<NewsRow[]>;
  /** Null when there is no page at the URL. Throws OutOfScopeUrlError for forbidden URLs. */
  fetch(url: string): Promise<FetchedResource | null>;
}
