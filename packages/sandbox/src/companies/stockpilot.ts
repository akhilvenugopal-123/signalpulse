import type { SandboxCompany } from "../types";

/**
 * Does not fit. Recently funded B2B SaaS, but it sells only to small Indian retailers: no
 * enterprise plan, no customers abroad, no security hiring, so SOC 2 isn't a buying priority.
 */
export const stockpilot: SandboxCompany = {
  slug: "stockpilot",
  domain: "stockpilot.example",
  name: "Stockpilot",
  tagline: "Billing and stock for India's small shops.",
  industry: "B2B SaaS: inventory and billing for small retailers",
  hq: "Pune, India",
  country: "India",
  employeeCount: 48,
  latestFunding: {
    round: "Series A",
    amountUsd: 9_000_000,
    announcedOn: "2026-07-07",
    leadInvestor: "Tidewater Capital",
    otherInvestors: [],
  },
  techStack: ["nuxt", "vue", "gcp"],
  security: { soc2: "none", iso27001: false },
  enterprise: { plan: false, customerRegions: ["India"] },
  pages: [
    {
      path: "/",
      kind: "homepage",
      title: "Billing and stock for India's small shops",
      sections: [
        {
          paragraphs: [
            "Stockpilot helps kirana stores, pharmacies and hardware shops bill customers, track stock and send GST invoices from a phone, even when the internet drops.",
            "Over 60,000 shops in Maharashtra, Karnataka and Gujarat use Stockpilot every day.",
          ],
        },
      ],
    },
    {
      path: "/pricing",
      kind: "pricing",
      title: "Pricing",
      sections: [
        {
          paragraphs: [
            "Simple plans for shops with up to 5 outlets. Pay monthly in rupees, cancel any time.",
          ],
        },
        { heading: "Free", bullets: ["Billing for one outlet.", "Up to 500 items."] },
        { heading: "Basic: Rs 399 per month", bullets: ["Unlimited items.", "GST invoices."] },
        {
          heading: "Pro: Rs 999 per month",
          bullets: ["Up to 5 outlets.", "Stock transfer between outlets."],
        },
      ],
    },
    {
      path: "/careers",
      kind: "careers",
      title: "Careers",
      sections: [
        {
          paragraphs: [
            "We are 48 people in Pune, building for shopkeepers. This year we are growing our Android, support and backend teams.",
          ],
        },
      ],
    },
    {
      path: "/blog",
      kind: "blog",
      title: "Stockpilot blog",
      sections: [{ paragraphs: ["Tips for shop owners and notes from our team."] }],
    },
    {
      path: "/blog/offline-billing",
      kind: "blog",
      title: "Billing that keeps working when the internet doesn't",
      publishedOn: "2026-09-30",
      sections: [
        {
          paragraphs: [
            "Many of our shops lose connectivity several times a day. Stockpilot now stores every bill on the phone and syncs it when the network comes back.",
          ],
        },
      ],
    },
    {
      path: "/press",
      kind: "press",
      title: "Press",
      sections: [{ paragraphs: ["Company announcements."] }],
    },
    {
      path: "/press/series-a",
      kind: "press",
      title: "Stockpilot raises $9M Series A led by Tidewater Capital",
      publishedOn: "2026-07-07",
      sections: [
        {
          paragraphs: [
            "Pune, 7 July 2026. Stockpilot today announced a $9 million Series A led by Tidewater Capital. The funding will take Stockpilot to small shops in five more states.",
          ],
        },
      ],
    },
  ],
};
