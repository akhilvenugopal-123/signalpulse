import { describe, expect, it } from "vitest";

import { isTrustPage, quoteAppears } from "./grounding";
import { sourceKind } from "./persist";

const page = `# Supportbay raises $14M Series A

Bengaluru, 19 August 2026. Supportbay, the helpdesk for fast-growing support teams, today announced a $14 million Series A led by Northpeak Ventures, with participation from Saffron Hill Capital.

- SOC 2 Type II: planned. Our first audit window opens in Q1 2027.`;

describe("quoteAppears", () => {
  it("finds exact quotes, ignoring case, spacing, curly quotes and list markers", () => {
    expect(quoteAppears("today announced a $14 million Series A", page)).toEqual({
      found: true,
      exact: true,
    });
    expect(quoteAppears("“SOC 2 Type II:   planned.”", page)).toEqual({ found: true, exact: true });
  });

  it("accepts a lightly trimmed quote when every number still matches", () => {
    expect(
      quoteAppears("Supportbay announced a $14 million Series A led by Northpeak Ventures", page),
    ).toEqual({ found: true, exact: false });
  });

  it("rejects a quote whose numbers differ from the page", () => {
    expect(
      quoteAppears("today announced a $40 million Series A led by Northpeak Ventures", page),
    ).toEqual({ found: false });
  });

  it("rejects words the page doesn't contain", () => {
    expect(quoteAppears("Supportbay is fully SOC 2 Type II certified", page)).toEqual({
      found: false,
    });
  });
});

describe("page classification", () => {
  it.each([
    ["/sandbox/sites/acme.example", "homepage"],
    ["/sandbox/sites/acme.example/security", "trust"],
    ["/sandbox/sites/acme.example/pricing", "pricing"],
    ["/sandbox/sites/acme.example/careers", "careers"],
    ["/sandbox/sites/acme.example/blog/launch", "blog"],
    ["/sandbox/sites/acme.example/press/series-a", "press"],
    ["/sandbox/news/acme-raises", "news"],
    ["/sandbox/jobs/acme-1", "job_board"],
    ["https://acme.com/trust", "trust"],
    ["https://acme.com/about", "other"],
  ] as const)("%s is a %s page", (url, kind) => {
    expect(sourceKind(url)).toBe(kind);
  });

  it("only treats security and trust pages as the source of compliance status", () => {
    expect(isTrustPage("/sandbox/sites/acme.example/security")).toBe(true);
    expect(isTrustPage("https://acme.com/trust-center")).toBe(true);
    expect(isTrustPage("/sandbox/sites/acme.example/blog/security-tips-for-recruiters")).toBe(
      false,
    );
  });
});
