import { describe, expect, it } from "vitest";

import { ACME_TRUST } from "../seller";
import { researchSystemPrompt } from "./prompt";

describe("research prompt", () => {
  it("says what each qualification answer means, so the model doesn't have to guess", () => {
    const prompt = researchSystemPrompt(ACME_TRUST, "talentgrid.example", 12);
    // A live run once read "SOC 2: not yet. We are building our security programme." as an
    // audit in progress, which rules a lead out.
    expect(prompt).toContain(
      '- soc2: Does the company already have a SOC 2 report? Answers: none (no report and no audit under way ("not yet", or still building a security programme)), planned',
    );
    expect(prompt).toContain(
      "in_progress (the audit has started: an auditor is engaged or the audit period is running)",
    );
    expect(prompt).toMatch(/certified \(certified\), unknown\. Only the company's own/);
  });
});
