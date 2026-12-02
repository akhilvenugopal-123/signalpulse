import { DEMO_ICP, SANDBOX_AS_OF } from "@signalpulse/sandbox";
import { describe, expect, it } from "vitest";

import { fundedSince, monthsBefore } from "./dates";
import { compareIcp, EXPECTED_DEMO_ICP } from "./demo-expectation";
import { icpSchema, type Icp } from "./schema";

const failures = (actual: Icp) =>
  compareIcp(actual)
    .filter((check) => !check.ok)
    .map((check) => check.field);

describe("EXPECTED_DEMO_ICP", () => {
  it("is a valid ICP", () => {
    expect(icpSchema.parse(EXPECTED_DEMO_ICP)).toEqual(EXPECTED_DEMO_ICP);
  });

  it("agrees with the sandbox's demo criteria", () => {
    const { criteria } = DEMO_ICP;
    expect(EXPECTED_DEMO_ICP.industry).toBe(criteria.industry);
    expect(EXPECTED_DEMO_ICP.hqCountry).toBe(criteria.country);
    expect(EXPECTED_DEMO_ICP.sellsToRegions).toEqual([...criteria.enterpriseRegions]);
    expect(EXPECTED_DEMO_ICP.excludeCrmAccounts).toBe(criteria.excludeCrmAccounts);
    expect(fundedSince(EXPECTED_DEMO_ICP, SANDBOX_AS_OF)).toBe(criteria.raisedOnOrAfter);
    // criteria.minEmployees (30) is a filter the sandbox adds; the rep's sentence never says it,
    // so a correct parse leaves employee counts null.
    expect(DEMO_ICP.query).not.toMatch(/\d+\s*(\+|employees|people)/i);
  });
});

describe("compareIcp", () => {
  it("passes the expected ICP", () => {
    expect(failures(EXPECTED_DEMO_ICP)).toEqual([]);
  });

  it("is lenient about wording", () => {
    expect(
      failures({
        ...EXPECTED_DEMO_ICP,
        industry: "B2B SaaS companies",
        hqCountry: "india",
        sellsToRegions: ["Europe", "United States", "US"],
        outreach: { draftEmails: true, angle: "the company's Enterprise expansion" },
      }),
    ).toEqual([]);
  });

  it("is strict about meaning", () => {
    expect(
      failures({
        ...EXPECTED_DEMO_ICP,
        fundedWithinMonths: 12,
        minEmployees: 30,
        sellsToRegions: ["US"],
        soc2: null,
        outreach: { draftEmails: true, angle: "their new funding" },
      }),
    ).toEqual(["fundedWithinMonths", "minEmployees", "sellsToRegions", "soc2", "outreach.angle"]);
  });
});

describe("monthsBefore", () => {
  it("counts back calendar months in UTC", () => {
    expect(monthsBefore("2026-11-15", 6)).toBe("2026-05-15");
    expect(monthsBefore("2026-02-10", 3)).toBe("2025-11-10");
  });

  it("clamps to the end of a shorter month", () => {
    expect(monthsBefore("2026-08-31", 6)).toBe("2026-02-28");
    expect(monthsBefore("2028-05-31", 3)).toBe("2028-02-29");
  });

  it("returns null when the ICP doesn't filter on funding", () => {
    expect(fundedSince({ fundedWithinMonths: null }, SANDBOX_AS_OF)).toBeNull();
  });
});
