import type { SandboxCompany } from "../types";

/**
 * Strong fit. Raised a Series A in Aug 2026, launched an Enterprise plan, signed a US retail
 * chain, is hiring its first security lead, and says SOC 2 is only "planned".
 */
export const supportbay: SandboxCompany = {
  slug: "supportbay",
  domain: "supportbay.example",
  name: "Supportbay",
  tagline: "The helpdesk for fast-growing support teams.",
  industry: "B2B SaaS: customer support software",
  hq: "Bengaluru, India",
  country: "India",
  employeeCount: 85,
  latestFunding: {
    round: "Series A",
    amountUsd: 14_000_000,
    announcedOn: "2026-08-19",
    leadInvestor: "Northpeak Ventures",
    otherInvestors: ["Saffron Hill Capital"],
  },
  techStack: ["nextjs", "react", "aws", "segment"],
  security: { soc2: "planned", iso27001: false },
  enterprise: { plan: true, customerRegions: ["India", "SEA", "US"] },
  pages: [
    {
      path: "/",
      kind: "homepage",
      title: "The helpdesk for fast-growing support teams",
      sections: [
        {
          paragraphs: [
            "Supportbay brings email, chat and WhatsApp conversations into one shared inbox, so support teams answer faster without losing context.",
            "More than 2,400 companies across India, Southeast Asia and the US run their support on Supportbay, including Northfield Retail Group.",
          ],
        },
        {
          heading: "Why teams switch",
          bullets: [
            "One inbox for every channel, with collision detection.",
            "Suggested replies drafted from your own help center.",
            "SLAs, escalations and reporting that managers actually read.",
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
          heading: "Starter: $15 per agent per month",
          bullets: ["Shared inbox for email and chat.", "Basic reporting."],
        },
        {
          heading: "Growth: $39 per agent per month",
          bullets: ["WhatsApp and social channels.", "SLAs, automations and suggested replies."],
        },
        {
          heading: "Enterprise: custom pricing",
          paragraphs: ["New in September 2026, for support teams of 200 agents or more."],
          bullets: [
            "SAML single sign-on (SSO) and SCIM user provisioning.",
            "Audit logs and custom data retention.",
            "Data residency in the US or the EU.",
            "99.9% uptime SLA and a dedicated success manager.",
          ],
        },
      ],
    },
    {
      path: "/security",
      kind: "trust",
      title: "Security at Supportbay",
      sections: [
        {
          paragraphs: [
            "Customer data is encrypted in transit and at rest, and hosted on AWS in Mumbai, Virginia and Frankfurt.",
          ],
        },
        {
          heading: "Certifications",
          bullets: [
            "SOC 2 Type II: planned. Our first audit window opens in Q1 2027.",
            "ISO 27001: not yet.",
            "Independent penetration test: completed in July 2026.",
          ],
        },
        {
          paragraphs: [
            "Need our security questionnaire answers? Ask your account manager and we will share them within two working days.",
          ],
        },
      ],
    },
    {
      path: "/careers",
      kind: "careers",
      title: "Careers at Supportbay",
      sections: [
        {
          paragraphs: [
            "We are 85 people in Bengaluru. After our Series A we are moving upmarket: larger customers, longer contracts and the security work that comes with them.",
          ],
        },
        {
          heading: "How we work",
          bullets: [
            "Hybrid: three days a week in our Koramangala office.",
            "Every new joiner spends their first week answering real support tickets.",
          ],
        },
      ],
    },
    {
      path: "/blog",
      kind: "blog",
      title: "Supportbay blog",
      sections: [{ paragraphs: ["Product news and lessons from support teams."] }],
    },
    {
      path: "/blog/introducing-enterprise",
      kind: "blog",
      title: "Introducing Supportbay Enterprise",
      publishedOn: "2026-09-15",
      sections: [
        {
          paragraphs: [
            "Over the last year, larger support teams, many of them in the US, kept asking us for the same things: single sign-on, audit logs, and control over where their data lives.",
            "Today we are launching Supportbay Enterprise. It adds SAML SSO, SCIM provisioning, audit logs, data residency in the US or the EU, and a 99.9% uptime SLA.",
            "Enterprise customers also get a dedicated success manager and help with their security reviews.",
          ],
        },
      ],
    },
    {
      path: "/press",
      kind: "press",
      title: "Press",
      sections: [{ paragraphs: ["Announcements and media resources."] }],
    },
    {
      path: "/press/series-a",
      kind: "press",
      title: "Supportbay raises $14M Series A led by Northpeak Ventures",
      publishedOn: "2026-08-19",
      sections: [
        {
          paragraphs: [
            "Bengaluru, 19 August 2026. Supportbay, the helpdesk for fast-growing support teams, today announced a $14 million Series A led by Northpeak Ventures, with participation from Saffron Hill Capital.",
            "The company will use the funding to build for larger customers in the US and Europe and to grow its sales and security teams.",
          ],
        },
      ],
    },
    {
      path: "/press/northfield-retail",
      kind: "press",
      title: "Northfield Retail Group rolls out Supportbay to 600 agents",
      publishedOn: "2026-10-14",
      sections: [
        {
          paragraphs: [
            "Bengaluru, 14 October 2026. Northfield Retail Group, a US chain of 300 stores, has moved its customer support team of 600 agents to Supportbay Enterprise.",
            "It is Supportbay's largest customer to date and its first US enterprise contract.",
          ],
        },
      ],
    },
  ],
};
