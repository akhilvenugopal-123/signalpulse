import { describe, expect, it } from "vitest";

import { ACME_TRUST } from "../seller";
import { checkQualification, isTrustPage, quoteAppears } from "./grounding";
import { sourceKind } from "./persist";
import type { QualificationAnswer } from "./report";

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

describe("checkQualification", () => {
  const trust = "/sandbox/sites/acme.example/security";
  const blog = "/sandbox/sites/acme.example/blog/news";
  const pages = {
    [trust]: { url: trust, text: "Certifications\n- SOC 2 Type II: planned for 2027." },
    [blog]: { url: blog, text: "We are fully SOC 2 certified." },
  };
  const check = (soc2: QualificationAnswer) =>
    checkQualification({
      seller: ACME_TRUST,
      answers: { soc2 },
      pages,
      canonicalUrl: (url) => url,
    })[0]!;

  it("keeps an answer quoted from the trust page", () => {
    expect(
      check({ answer: "planned", evidence: "SOC 2 Type II: planned", sourceUrl: trust }),
    ).toMatchObject({
      answer: "planned",
      verified: true,
    });
  });

  it.each([
    [
      { answer: "certified", evidence: "We are fully SOC 2 certified", sourceUrl: trust },
      "the quote doesn't appear on the cited page",
    ],
    [
      { answer: "certified", evidence: "We are fully SOC 2 certified", sourceUrl: blog },
      "this must come from the company's security or trust page",
    ],
    [
      { answer: "certified", evidence: "SOC 2", sourceUrl: "/sandbox/sites/acme.example/trust" },
      "the cited page was never read during this run",
    ],
    [{ answer: "certified" }, "no quote or source was given"],
  ])("downgrades %o to unknown", (given, reason) => {
    expect(check(given)).toMatchObject({
      claimed: "certified",
      answer: "unknown",
      verified: false,
      reason,
    });
  });

  it("downgrades an answer whose quote is about something else", () => {
    // A real run: the model answered ISO 27001 "no" with the trust page's SOC 2 line.
    const [, iso] = checkQualification({
      seller: ACME_TRUST,
      answers: {
        iso27001: { answer: "no", evidence: "SOC 2 Type II: planned", sourceUrl: trust },
      },
      pages,
      canonicalUrl: (u) => u,
    });
    expect(iso).toMatchObject({
      claimed: "no",
      answer: "unknown",
      verified: false,
      reason: "the quote doesn't mention ISO 27001",
    });
  });

  it("treats a missing answer as unknown", () => {
    const [, iso] = checkQualification({
      seller: ACME_TRUST,
      answers: {},
      pages,
      canonicalUrl: (u) => u,
    });
    expect(iso).toMatchObject({
      id: "iso27001",
      claimed: "unknown",
      answer: "unknown",
      verified: true,
    });
  });
});
