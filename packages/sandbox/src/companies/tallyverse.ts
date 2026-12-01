import type { SandboxCompany } from "../types";

/**
 * The trap. Recent funding, an Enterprise plan, US and UK customers and a security hire all look
 * perfect in the data APIs, but its trust page shows it already holds SOC 2 Type II and ISO 27001.
 */
export const tallyverse: SandboxCompany = {
  slug: "tallyverse",
  domain: "tallyverse.example",
  name: "Tallyverse",
  tagline: "Spend management for growing companies.",
  industry: "B2B SaaS: spend management",
  hq: "Mumbai, India",
  country: "India",
  employeeCount: 180,
  latestFunding: {
    round: "Series B",
    amountUsd: 40_000_000,
    announcedOn: "2026-09-10",
    leadInvestor: "Monsoon Peak Partners",
    otherInvestors: ["Northpeak Ventures"],
  },
  techStack: ["react", "aws", "intercom"],
  security: { soc2: "certified", iso27001: true },
  enterprise: { plan: true, customerRegions: ["India", "US", "UK"] },
  pages: [
    {
      path: "/",
      kind: "homepage",
      title: "Spend management for growing companies",
      sections: [
        {
          paragraphs: [
            "Corporate cards, expense claims and approvals in one place. Finance teams at 2,500 companies in India, the US and the UK close their books days faster with Tallyverse.",
          ],
        },
        {
          heading: "Product",
          bullets: [
            "Corporate cards with per-team budgets.",
            "Expense claims from a photo of the receipt.",
            "Approval flows that sync to your accounting software.",
          ],
        },
      ],
    },
    {
      path: "/pricing",
      kind: "pricing",
      title: "Pricing",
      sections: [
        { heading: "Team: $8 per user per month", bullets: ["Cards, expenses and approvals."] },
        {
          heading: "Enterprise: custom pricing",
          bullets: [
            "Multi-entity accounting and ERP integrations.",
            "SAML single sign-on (SSO) and audit logs.",
            "Dedicated implementation team.",
          ],
        },
      ],
    },
    {
      path: "/security",
      kind: "trust",
      title: "Trust center",
      sections: [
        {
          paragraphs: [
            "Tallyverse holds a SOC 2 Type II report (latest period ending June 2026) and is ISO 27001 certified.",
            "Customers and prospects can request the full SOC 2 Type II report and our ISO 27001 certificate through this trust center under NDA.",
          ],
        },
        {
          heading: "Controls",
          bullets: [
            "Annual SOC 2 Type II audit by an independent firm.",
            "Quarterly access reviews and continuous vulnerability scanning.",
          ],
        },
      ],
    },
    {
      path: "/careers",
      kind: "careers",
      title: "Work at Tallyverse",
      sections: [
        {
          paragraphs: [
            "We are 180 people across Mumbai and Bengaluru, building for finance teams at larger companies in India, the US and the UK.",
          ],
        },
      ],
    },
    {
      path: "/blog",
      kind: "blog",
      title: "Tallyverse blog",
      sections: [{ paragraphs: ["Product updates and engineering notes."] }],
    },
    {
      path: "/blog/how-we-ship-weekly",
      kind: "blog",
      title: "How a 40-engineer team ships every week",
      publishedOn: "2026-09-24",
      sections: [
        {
          paragraphs: [
            "We release Tallyverse every Thursday. Feature flags, a strong test suite and small pull requests make that boring, which is exactly what we want.",
          ],
        },
      ],
    },
    {
      path: "/press",
      kind: "press",
      title: "Press",
      sections: [{ paragraphs: ["News about Tallyverse."] }],
    },
    {
      path: "/press/series-b",
      kind: "press",
      title: "Tallyverse raises $40M Series B to grow in the US and UK",
      publishedOn: "2026-09-10",
      sections: [
        {
          paragraphs: [
            "Mumbai, 10 September 2026. Tallyverse today announced a $40 million Series B led by Monsoon Peak Partners, with Northpeak Ventures participating.",
            "The company will use the funding to expand its US and UK teams and to build for companies with more than 1,000 employees.",
          ],
        },
      ],
    },
  ],
};
