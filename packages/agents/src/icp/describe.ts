import { fundedSince } from "./dates";
import type { Icp } from "./schema";

/** The ICP as short labels, e.g. ["B2B SaaS", "India", "funded since 2026-06-04", ...]. */
export function describeIcp(icp: Icp, asOf: string): string[] {
  const since = fundedSince(icp, asOf);
  return [
    icp.industry,
    icp.hqCountry,
    since && `funded since ${since}`,
    icp.sellsToRegions.length > 0 && `sells to ${icp.sellsToRegions.join(", ")}`,
    icp.sellsToEnterprise && "enterprise",
    icp.excludeCrmAccounts && "skip CRM accounts",
  ].filter((part): part is string => typeof part === "string" && part.length > 0);
}
