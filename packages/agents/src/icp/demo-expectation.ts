import type { Icp } from "./schema";

/**
 * What a correct parse of the demo request (DEMO_ICP.query in @signalpulse/sandbox) looks like:
 *
 *   "Find Indian B2B SaaS companies that raised money in the last 6 months, now sell to US or EU
 *    enterprises, and don't have a SOC 2 report yet. Skip anyone already in our CRM. Draft short
 *    emails tied to their enterprise push."
 *
 * Employee counts are null: the request doesn't give any, and the parser must not invent them.
 */
export const EXPECTED_DEMO_ICP: Icp = {
  industry: "B2B SaaS",
  hqCountry: "India",
  fundedWithinMonths: 6,
  minEmployees: null,
  maxEmployees: null,
  sellsToRegions: ["US", "EU"],
  sellsToEnterprise: true,
  soc2: "no_report",
  excludeCrmAccounts: true,
  outreach: { draftEmails: true, angle: "their enterprise push" },
};

export interface FieldCheck {
  field: string;
  ok: boolean;
  expected: unknown;
  actual: unknown;
}

const REGION_ALIASES: Record<string, string> = {
  "united states": "US",
  usa: "US",
  "u.s.": "US",
  america: "US",
  europe: "EU",
  "european union": "EU",
  "united kingdom": "UK",
  britain: "UK",
  "southeast asia": "SEA",
  "south east asia": "SEA",
};

function normalizeText(value: string | null): string | null {
  return value === null ? null : value.toLowerCase().replace(/\s+/g, " ").trim();
}

function normalizeRegions(regions: string[]): string[] {
  const codes = regions.map((region) => {
    const key = region.toLowerCase().trim();
    return REGION_ALIASES[key] ?? region.trim().toUpperCase();
  });
  return [...new Set(codes)].sort();
}

/** Text fields pass when the expected words appear, so "B2B SaaS companies" still matches. */
function textMatches(actual: string | null, expected: string | null): boolean {
  const a = normalizeText(actual);
  const e = normalizeText(expected);
  return e === null ? a === null : a !== null && a.includes(e);
}

/**
 * Field-by-field comparison of a parsed ICP with the expected one. Lenient about wording
 * (case, "United States" vs "US"), strict about meaning (numbers, booleans, enums, nulls).
 */
export function compareIcp(actual: Icp, expected: Icp = EXPECTED_DEMO_ICP): FieldCheck[] {
  const check = (field: string, ok: boolean, e: unknown, a: unknown): FieldCheck => ({
    field,
    ok,
    expected: e,
    actual: a,
  });
  const regionsA = normalizeRegions(actual.sellsToRegions);
  const regionsE = normalizeRegions(expected.sellsToRegions);
  const angleE = expected.outreach.angle;
  // The angle is free text, so it only has to mention the expected angle's most specific
  // (longest) word: "their enterprise push" -> "enterprise".
  const angleKeyword = (normalizeText(angleE) ?? "")
    .split(" ")
    .reduce((longest, word) => (word.length > longest.length ? word : longest), "");

  return [
    check(
      "industry",
      textMatches(actual.industry, expected.industry),
      expected.industry,
      actual.industry,
    ),
    check(
      "hqCountry",
      textMatches(actual.hqCountry, expected.hqCountry),
      expected.hqCountry,
      actual.hqCountry,
    ),
    check(
      "fundedWithinMonths",
      actual.fundedWithinMonths === expected.fundedWithinMonths,
      expected.fundedWithinMonths,
      actual.fundedWithinMonths,
    ),
    check(
      "minEmployees",
      actual.minEmployees === expected.minEmployees,
      expected.minEmployees,
      actual.minEmployees,
    ),
    check(
      "maxEmployees",
      actual.maxEmployees === expected.maxEmployees,
      expected.maxEmployees,
      actual.maxEmployees,
    ),
    check("sellsToRegions", regionsA.join() === regionsE.join(), regionsE, regionsA),
    check(
      "sellsToEnterprise",
      actual.sellsToEnterprise === expected.sellsToEnterprise,
      expected.sellsToEnterprise,
      actual.sellsToEnterprise,
    ),
    check("soc2", actual.soc2 === expected.soc2, expected.soc2, actual.soc2),
    check(
      "excludeCrmAccounts",
      actual.excludeCrmAccounts === expected.excludeCrmAccounts,
      expected.excludeCrmAccounts,
      actual.excludeCrmAccounts,
    ),
    check(
      "outreach.draftEmails",
      actual.outreach.draftEmails === expected.outreach.draftEmails,
      expected.outreach.draftEmails,
      actual.outreach.draftEmails,
    ),
    check(
      "outreach.angle",
      angleE === null
        ? actual.outreach.angle === null
        : (normalizeText(actual.outreach.angle) ?? "").includes(angleKeyword),
      angleE,
      actual.outreach.angle,
    ),
  ];
}
