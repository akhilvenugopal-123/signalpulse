import { describe, expect, it } from "vitest";

import { answerKeys } from "./answer-keys";
import { caseStudies, findCaseStudy, retrievalQueries } from "./case-studies";

const textOf = (slug: string) => {
  const study = findCaseStudy(slug)!;
  return [study.title, study.summary, ...study.body].join(" ");
};

describe("seller case studies", () => {
  it("have unique slugs and fictional customers", () => {
    const slugs = caseStudies.map((s) => s.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const study of caseStudies) {
      expect(study.slug).toMatch(new RegExp(`^${study.customerName.toLowerCase()}-`));
      expect(study.body.length).toBeGreaterThanOrEqual(3);
    }
  });

  it("state every headline metric in their text, so a cited number can be checked", () => {
    for (const study of caseStudies) {
      const digits = new Set(
        textOf(study.slug)
          .replace(/(\d),(\d)/g, "$1$2")
          .match(/\d+/g),
      );
      for (const [name, value] of Object.entries(study.metrics)) {
        expect(digits.has(String(value)), `${study.slug}.${name} = ${value}`).toBe(true);
      }
    }
  });

  it("contain no em or en dashes, which the copywriter would copy into emails", () => {
    for (const study of caseStudies) expect(textOf(study.slug)).not.toMatch(/[\u2013\u2014]/);
  });
});

describe("retrieval answer keys", () => {
  it("point only at case studies that exist", () => {
    for (const query of retrievalQueries) {
      expect(query.relevant.length).toBeGreaterThan(0);
      for (const slug of query.relevant) expect(findCaseStudy(slug), slug).toBeDefined();
    }
    for (const key of answerKeys) {
      for (const slug of key.bestCaseStudies ?? []) expect(findCaseStudy(slug), slug).toBeDefined();
    }
  });

  it("name a best case study for every fit company", () => {
    for (const key of answerKeys.filter((k) => k.icpFit)) {
      expect(key.bestCaseStudies?.length, key.companySlug).toBeGreaterThan(0);
    }
  });

  it("give every case study at least one query that should find it", () => {
    const covered = new Set(retrievalQueries.flatMap((q) => q.relevant));
    for (const study of caseStudies) expect(covered.has(study.slug), study.slug).toBe(true);
  });
});
