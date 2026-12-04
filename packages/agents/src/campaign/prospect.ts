/**
 * The prospector: turns the ICP into a company search (the MCP search_companies tool) and drops
 * companies the CRM says to skip. It's deliberately not an LLM: mapping ICP fields to search
 * filters is exact work that code does reliably, for free. Search results are leads; the
 * research agent verifies them.
 */
import { startObservation } from "@langfuse/tracing";

import { fundedSince } from "../icp/dates";
import type { Icp } from "../icp/schema";
import type { ResearchTools } from "../research/mcp-tools";
import { crmExclusionReason, type Crm, type CrmRecord } from "./crm";

export interface Candidate {
  name: string;
  domain: string;
  website: string;
  industry: string;
  hq: string;
  country: string;
  employeeCount: number;
  latestFunding: { round: string; amountUsd: number; announcedOn: string; leadInvestor: string };
}

export interface ExcludedCompany {
  candidate: Candidate;
  reason: string;
  crm: CrmRecord;
}

export interface ProspectResult {
  /** The search_companies arguments derived from the ICP. */
  filters: Record<string, unknown>;
  /** Companies to research, most recently funded first. */
  candidates: Candidate[];
  /** Companies the search found but the CRM rules out. */
  excluded: ExcludedCompany[];
  /** Found but over the research limit. */
  overLimit: Candidate[];
}

/** "B2B SaaS companies" -> "B2B SaaS": the search matches industry text, not plurals of "company". */
export function industryFilter(industry: string): string {
  return industry
    .replace(/\b(companies|company|startups?|firms?|businesses|vendors?)\b/gi, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function searchFiltersFor(icp: Icp, asOf: string): Record<string, unknown> {
  const since = fundedSince(icp, asOf);
  const industry = icp.industry ? industryFilter(icp.industry) : "";
  return {
    ...(industry && { industry }),
    ...(icp.hqCountry && { country: icp.hqCountry }),
    ...(since && { fundedSince: since }),
    ...(icp.minEmployees !== null && { minEmployees: icp.minEmployees }),
    ...(icp.maxEmployees !== null && { maxEmployees: icp.maxEmployees }),
    limit: 25,
  };
}

export interface ProspectOptions {
  tools: ResearchTools;
  icp: Icp;
  /** "Today" for relative dates (the sandbox uses a fixed date). */
  asOf: string;
  crm: Crm;
  /** Most companies to research in one campaign (protects free-tier quotas). Default 5. */
  maxCompanies?: number;
}

export async function prospect(options: ProspectOptions): Promise<ProspectResult> {
  const filters = searchFiltersFor(options.icp, options.asOf);
  const span = startObservation("tool search_companies", { input: filters }, { asType: "tool" });
  const outcome = await options.tools.call("search_companies", filters);
  if (outcome.isError) {
    span.update({ output: outcome.text, level: "ERROR" }).end();
    throw new Error(`Company search failed: ${outcome.text}`);
  }
  const found = (outcome.structured?.results ?? []) as Candidate[];
  span.update({ output: { companies: found.map((c) => c.domain) } }).end();

  const allowed: Candidate[] = [];
  const excluded: ExcludedCompany[] = [];
  for (const candidate of found) {
    const record = await options.crm.lookup(candidate.domain);
    const reason = crmExclusionReason(record, options.icp.excludeCrmAccounts);
    if (reason && record) excluded.push({ candidate, reason, crm: record });
    else allowed.push(candidate);
  }
  startObservation(
    "crm check",
    {
      input: { companies: found.length, skipExisting: options.icp.excludeCrmAccounts },
      output: excluded.map((e) => ({ domain: e.candidate.domain, reason: e.reason })),
    },
    { asType: "guardrail" },
  ).end();

  const limit = options.maxCompanies ?? 5;
  return {
    filters,
    candidates: allowed.slice(0, limit),
    excluded,
    overLimit: allowed.slice(limit),
  };
}
