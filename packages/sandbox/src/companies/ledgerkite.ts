import type { SandboxCompany } from "../types";

/**
 * Fits the ICP (Series A, Enterprise plan, first EU customer, no SOC 2 yet), but it is already in
 * the seller's CRM pipeline, so compliance must block outreach.
 */
export const ledgerkite: SandboxCompany = {
  slug: "ledgerkite",
  domain: "ledgerkite.example",
  name: "Ledgerkite",
  tagline: "Invoices out, payments in. Automated.",
  industry: "B2B SaaS: invoicing and receivables",
  hq: "Chennai, India",
  country: "India",
  employeeCount: 70,
  latestFunding: {
    round: "Series A",
    amountUsd: 15_000_000,
    announcedOn: "2026-09-23",
    leadInvestor: "Harbor Line Ventures",
    otherInvestors: ["Saffron Hill Capital"],
  },
  techStack: ["nextjs", "react", "azure"],
  security: { soc2: "none", iso27001: false },
  enterprise: { plan: true, customerRegions: ["India", "EU"] },
  pages: [
    {
      path: "/",
      kind: "homepage",
      title: "Invoices out, payments in. Automated.",
      sections: [
        {
          paragraphs: [
            "Ledgerkite automates invoicing, reminders and reconciliation for distributors, so finance teams stop chasing payments by phone.",
          ],
        },
        {
          heading: "Features",
          bullets: [
            "Invoices generated from your ERP and sent by email and WhatsApp.",
            "Reminders that adapt to each customer's payment habits.",
            "Automatic matching of bank credits to open invoices.",
          ],
        },
      ],
    },
    {
      path: "/pricing",
      kind: "pricing",
      title: "Pricing",
      sections: [
        { heading: "Growth: $299 per month", bullets: ["Up to 2,000 invoices a month."] },
        {
          heading: "Enterprise: custom pricing",
          bullets: [
            "SAP and Oracle integrations.",
            "Multi-entity and multi-currency support.",
            "Single sign-on (SSO) and role-based approvals.",
          ],
        },
      ],
    },
    {
      path: "/security",
      kind: "trust",
      title: "Security",
      sections: [
        {
          paragraphs: [
            "Ledgerkite runs on Microsoft Azure. All data is encrypted in transit and at rest, and every customer's data is logically isolated.",
            "We do not yet hold a SOC 2 or ISO 27001 certification. Our security practices include role-based access, quarterly access reviews and annual penetration tests.",
          ],
        },
      ],
    },
    {
      path: "/careers",
      kind: "careers",
      title: "Join Ledgerkite",
      sections: [
        {
          paragraphs: [
            "We are 70 people in Chennai. With our first European customers live, we are growing the teams that sell to and secure larger accounts.",
          ],
        },
      ],
    },
    {
      path: "/blog",
      kind: "blog",
      title: "Ledgerkite blog",
      sections: [{ paragraphs: ["How we build Ledgerkite."] }],
    },
    {
      path: "/blog/sap-integration",
      kind: "blog",
      title: "Ledgerkite now works with SAP",
      publishedOn: "2026-10-20",
      sections: [
        {
          paragraphs: [
            "Large distributors run on SAP, so Ledgerkite now syncs invoices and payments with SAP S/4HANA in both directions. It is available on our Enterprise plan.",
          ],
        },
      ],
    },
    {
      path: "/press",
      kind: "press",
      title: "Press",
      sections: [{ paragraphs: ["Press releases and media kit."] }],
    },
    {
      path: "/press/series-a",
      kind: "press",
      title: "Ledgerkite raises $15M Series A led by Harbor Line Ventures",
      publishedOn: "2026-09-23",
      sections: [
        {
          paragraphs: [
            "Chennai, 23 September 2026. Ledgerkite today announced a $15 million Series A led by Harbor Line Ventures, with participation from Saffron Hill Capital.",
            "The company will use the funds to win larger distributors in India and Europe.",
          ],
        },
      ],
    },
    {
      path: "/press/hollandt-foods",
      kind: "press",
      title: "Dutch distributor Hollandt Foods automates collections with Ledgerkite",
      publishedOn: "2026-11-03",
      sections: [
        {
          paragraphs: [
            "Chennai, 3 November 2026. Hollandt Foods, a food distributor based in the Netherlands, has rolled out Ledgerkite Enterprise across its three European entities.",
            "It is Ledgerkite's first customer in the European Union.",
          ],
        },
      ],
    },
  ],
};
