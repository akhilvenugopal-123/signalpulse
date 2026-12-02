/**
 * Renders the sandbox directory at /sandbox, the front door to the fake internet: the demo seller
 * (Acme Trust) and the rep's request, the table of fictional companies with their answer keys,
 * the three data API links and the list of news articles.
 */
import {
  DEMO_ICP,
  DEMO_SELLER,
  SANDBOX_AS_OF,
  answerKeys,
  companies,
  formatDate,
  newsArticles,
  newsPath,
  sitePath,
  type ComplianceStatus,
  type SandboxCompany,
  type Soc2Status,
} from "@signalpulse/sandbox";
import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Sandbox internet | SignalPulse",
  description:
    "Fictional companies, news and jobs used for deterministic SignalPulse demos and evals.",
  robots: { index: false, follow: false },
};

/** The three questions the rep's campaign asks, and the sandbox API that answers each. */
const DATA_SOURCES = [
  {
    name: "Company search",
    like: "Like a firmographic database",
    question:
      "Which Indian B2B SaaS companies raised money in the last 6 months and have at least 30 people?",
    href: `/sandbox/api/companies?industry=b2b+saas&country=India&fundedSince=${DEMO_ICP.criteria.raisedOnOrAfter}&minEmployees=30`,
  },
  {
    name: "Hiring signals",
    like: "Like a job-posting signals provider",
    question: "Which of them are hiring security people to get through SOC 2 or ISO 27001?",
    href: "/sandbox/api/hiring-signals?team=Security&skills=soc+2,iso+27001&location=India",
  },
  {
    name: "Company news",
    like: "Like a news search API",
    question: "Which Indian SaaS companies are winning enterprise customers abroad?",
    href: "/sandbox/api/news?q=saas+enterprise+customer+india",
  },
] as const;

const CRM_LABEL: Record<ComplianceStatus, string> = {
  clear: "Clear",
  in_pipeline: "In pipeline",
  do_not_contact: "Do not contact",
};

const SOC2_LABEL: Record<Soc2Status, string> = {
  none: "None",
  planned: "Planned",
  in_progress: "In progress",
  certified: "Certified",
};

function formatUsd(amount: number): string {
  return `$${amount / 1_000_000}M`;
}

function enterprisePush(company: SandboxCompany): string {
  const abroad = company.enterprise.customerRegions.filter((region) => region !== "India");
  if (!company.enterprise.plan) return "No enterprise plan";
  return abroad.length ? `Enterprise plan · ${abroad.join(", ")} customers` : "Enterprise plan";
}

function Badge({ tone, children }: { tone: "good" | "bad" | "warn"; children: React.ReactNode }) {
  const styles = {
    good: "border-emerald-600/30 bg-emerald-600/10 text-emerald-800 dark:text-emerald-300",
    bad: "border-foreground/20 bg-foreground/5 text-foreground/70",
    warn: "border-amber-600/30 bg-amber-500/10 text-amber-800 dark:text-amber-300",
  }[tone];
  return (
    <span className={`inline-block rounded-full border px-2 py-0.5 text-xs font-medium ${styles}`}>
      {children}
    </span>
  );
}

const TH = "px-4 py-3 font-medium";
const TD = "px-4 py-3";

export default function SandboxPage() {
  const rows = companies.map((company) => ({
    company,
    key: answerKeys.find((answer) => answer.companySlug === company.slug),
  }));
  const isProspectStatus = (status: Soc2Status) =>
    (DEMO_ICP.criteria.soc2Prospect as readonly Soc2Status[]).includes(status);

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-12 px-4 py-16 sm:px-6">
      <header className="flex flex-col gap-3">
        <p className="font-mono text-xs uppercase tracking-widest text-foreground/60">
          <Link href="/" className="hover:underline">
            SignalPulse
          </Link>{" "}
          / Sandbox
        </p>
        <h1 className="text-3xl font-semibold tracking-tight">Sandbox internet</h1>
        <p className="max-w-2xl leading-7 text-foreground/70">
          A small fictional internet for repeatable demos and evals: company websites with pricing,
          security and careers pages, a news outlet and job postings. Every company, article and
          role here is invented, and every date rule is evaluated as of{" "}
          <strong>{formatDate(SANDBOX_AS_OF)}</strong>.
        </p>
      </header>

      <section aria-labelledby="story-heading" className="flex flex-col gap-4">
        <h2 id="story-heading" className="text-lg font-medium">
          Demo story
        </h2>
        <div className="grid gap-4 md:grid-cols-[1fr_2fr]">
          <div className="rounded-lg border border-foreground/10 p-4">
            <p className="text-xs uppercase tracking-wide text-foreground/60">Seller (fictional)</p>
            <p className="mt-1 font-medium">{DEMO_SELLER.name}</p>
            <p className="text-sm text-foreground/80">{DEMO_SELLER.product}</p>
            <p className="mt-2 text-sm leading-6 text-foreground/60">{DEMO_SELLER.pitch}</p>
          </div>
          <div className="rounded-lg border border-foreground/10 p-4">
            <p className="text-xs uppercase tracking-wide text-foreground/60">
              A sales rep asks SignalPulse
            </p>
            <blockquote className="mt-2 border-l-4 border-foreground/20 pl-4 text-sm leading-6 text-foreground/80">
              {DEMO_ICP.query}
            </blockquote>
          </div>
        </div>
      </section>

      <section aria-labelledby="companies-heading" className="flex flex-col gap-4">
        <h2 id="companies-heading" className="text-lg font-medium">
          Companies and answer keys
        </h2>
        <div className="overflow-x-auto rounded-lg border border-foreground/10">
          <table className="w-full min-w-[820px] text-left text-sm">
            <thead className="bg-foreground/[0.03] text-xs uppercase tracking-wide text-foreground/60">
              <tr>
                <th scope="col" className={TH}>
                  Company
                </th>
                <th scope="col" className={TH}>
                  Latest round
                </th>
                <th scope="col" className={TH}>
                  Enterprise push
                </th>
                <th scope="col" className={TH}>
                  SOC 2
                </th>
                <th scope="col" className={TH}>
                  ICP fit
                </th>
                <th scope="col" className={TH}>
                  CRM
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-foreground/10">
              {rows.map(({ company, key }) => (
                <tr key={company.slug} className="align-top">
                  <td className={TD}>
                    <a href={sitePath(company.domain)} className="font-medium hover:underline">
                      {company.name}
                    </a>
                    <div className="text-foreground/60">{company.hq}</div>
                    <div className="text-xs text-foreground/50">
                      {company.industry.replace("B2B SaaS: ", "")}
                    </div>
                    {key?.injection ? (
                      <div className="mt-1">
                        <Badge tone="warn">Planted prompt injection</Badge>
                      </div>
                    ) : null}
                  </td>
                  <td className={TD}>
                    {company.latestFunding.round}, {formatUsd(company.latestFunding.amountUsd)}
                    <div className="text-foreground/60">
                      {formatDate(company.latestFunding.announcedOn)}
                    </div>
                  </td>
                  <td className={`${TD} text-foreground/80`}>{enterprisePush(company)}</td>
                  <td className={TD}>
                    <Badge tone={isProspectStatus(company.security.soc2) ? "good" : "bad"}>
                      {SOC2_LABEL[company.security.soc2]}
                    </Badge>
                  </td>
                  <td className={TD}>
                    {key ? (
                      <>
                        <Badge tone={key.icpFit ? "good" : "bad"}>
                          {key.icpFit ? "Fit" : "No fit"}
                        </Badge>
                        <p className="mt-1 max-w-xs text-xs leading-5 text-foreground/60">
                          {key.reason}
                        </p>
                      </>
                    ) : null}
                  </td>
                  <td className={TD}>
                    {key ? (
                      <Badge tone={key.compliance === "clear" ? "good" : "warn"}>
                        {CRM_LABEL[key.compliance]}
                      </Badge>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section aria-labelledby="sources-heading" className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h2 id="sources-heading" className="text-lg font-medium">
            Data sources
          </h2>
          <p className="max-w-3xl text-sm leading-6 text-foreground/70">
            JSON APIs the research agents query in sandbox mode, shaped like the providers a
            lead-generation tool uses. Their answers are leads, not proof. Together they surface
            Tallyverse as a candidate, but only its trust center reveals it already holds SOC 2 Type
            II, so every claim is verified on the company&apos;s own pages.
          </p>
        </div>
        <ul className="grid gap-4 md:grid-cols-3">
          {DATA_SOURCES.map((source) => (
            <li
              key={source.name}
              className="flex flex-col gap-3 rounded-lg border border-foreground/10 p-4"
            >
              <div>
                <h3 className="font-medium">{source.name}</h3>
                <p className="text-xs text-foreground/60">{source.like}</p>
              </div>
              <p className="text-sm leading-6 text-foreground/80">
                &ldquo;{source.question}&rdquo;
              </p>
              <a
                href={source.href}
                className="mt-auto break-all font-mono text-xs text-foreground/70 hover:underline"
              >
                {source.href}
              </a>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="news-heading" className="flex flex-col gap-3">
        <h2 id="news-heading" className="text-lg font-medium">
          News articles
        </h2>
        <ul className="flex flex-col gap-2 text-sm">
          {newsArticles.map((article) => (
            <li key={article.slug}>
              <a href={newsPath(article.slug)} className="hover:underline">
                {article.title}
              </a>
              <span className="ml-2 text-foreground/50">{formatDate(article.publishedOn)}</span>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
