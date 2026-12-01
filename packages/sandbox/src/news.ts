import type { NewsArticle } from "./types";

/** Articles from the sandbox's fictional news outlet (NEWS_OUTLET). */
export const newsArticles: readonly NewsArticle[] = [
  {
    slug: "supportbay-series-a",
    title: "Supportbay raises $14M to take its helpdesk upmarket",
    publishedOn: "2026-08-19",
    companySlugs: ["supportbay"],
    paragraphs: [
      "Bengaluru-based Supportbay has raised a $14 million Series A led by Northpeak Ventures, with Saffron Hill Capital joining the round.",
      "The customer support software company, used by more than 2,400 businesses, plans to build for larger customers in the US and Europe.",
    ],
  },
  {
    slug: "tallyverse-series-b",
    title: "Tallyverse lands $40M Series B to grow in the US and UK",
    publishedOn: "2026-09-10",
    companySlugs: ["tallyverse"],
    paragraphs: [
      "Mumbai's Tallyverse has raised a $40 million Series B led by Monsoon Peak Partners, with Northpeak Ventures participating.",
      "The spend management company serves around 2,500 businesses and will expand its US and UK teams.",
    ],
  },
  {
    slug: "stockpilot-series-a",
    title: "Stockpilot raises $9M to digitise India's small shops",
    publishedOn: "2026-07-07",
    companySlugs: ["stockpilot"],
    paragraphs: [
      "Pune-based Stockpilot has closed a $9 million Series A led by Tidewater Capital.",
      "Its billing and inventory app is used by over 60,000 small shops, and the company plans to expand to five more Indian states.",
    ],
  },
  {
    slug: "ledgerkite-series-a",
    title: "Ledgerkite raises $15M Series A to automate B2B collections",
    publishedOn: "2026-09-23",
    companySlugs: ["ledgerkite"],
    paragraphs: [
      "Chennai-based Ledgerkite has raised $15 million in a Series A led by Harbor Line Ventures, with Saffron Hill Capital participating.",
      "The invoicing software company wants to win larger distributors in India and Europe.",
    ],
  },
  {
    slug: "talentgrid-series-a",
    title: "Talentgrid raises $10M Series A as US staffing firms sign up",
    publishedOn: "2026-06-04",
    companySlugs: ["talentgrid"],
    paragraphs: [
      "Gurugram's Talentgrid has raised a $10 million Series A led by Northpeak Ventures.",
      "The recruiting software company says US staffing firms are its fastest-growing customer segment.",
    ],
  },
  {
    slug: "indian-saas-goes-enterprise",
    title: "Indian SaaS goes enterprise: five companies to watch",
    publishedOn: "2026-10-30",
    companySlugs: ["supportbay", "tallyverse", "stockpilot", "ledgerkite", "talentgrid"],
    paragraphs: [
      "More Indian SaaS companies are selling to large customers in the US and Europe. Here are five worth watching.",
      "Supportbay (Bengaluru) raised a $14 million Series A in August and signed Northfield Retail Group, a US chain, as its first enterprise customer.",
      "Tallyverse (Mumbai) raised a $40 million Series B in September and is expanding in the US and UK.",
      "Stockpilot (Pune) raised a $9 million Series A in July and is doubling down on small shops in India.",
      "Ledgerkite (Chennai) raised a $15 million Series A in September and won its first customer in the Netherlands.",
      "Talentgrid (Gurugram) raised a $10 million Series A in June and signed Brightway Staffing in the US.",
    ],
  },
];

export function findArticle(slug: string): NewsArticle | undefined {
  return newsArticles.find((article) => article.slug === slug);
}
