/**
 * Renders the sandbox directory at /sandbox, the front door to the fake internet: the demo seller
 * (Acme Trust) and the rep's request, a card per fictional company with its answer key and its
 * site's pages, the three data APIs, and the news articles and job posts.
 */
import {
  DEMO_ICP,
  DEMO_SELLER,
  SANDBOX_AS_OF,
  answerKeys,
  companies,
  formatDate,
  jobPath,
  jobPostings,
  newsArticles,
  newsPath,
  sitePath,
  type AnswerKey,
  type ComplianceStatus,
  type PageKind,
  type SandboxCompany,
  type Soc2Status,
} from "@signalpulse/sandbox";
import type { Metadata } from "next";

import {
  AlertTriangle,
  Briefcase,
  Building,
  Code,
  Database,
  ExternalLink,
  Newspaper,
  Search,
  Sparkles,
} from "@/components/icons";
import { PageHeader, SectionHeading } from "@/components/ui";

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
    icon: Database,
  },
  {
    name: "Hiring signals",
    like: "Like a job-posting signals provider",
    question: "Which of them are hiring security people to get through SOC 2 or ISO 27001?",
    href: "/sandbox/api/hiring-signals?team=Security&skills=soc+2,iso+27001&location=India",
    icon: Briefcase,
  },
  {
    name: "Company news",
    like: "Like a news search API",
    question: "Which Indian SaaS companies are winning enterprise customers abroad?",
    href: "/sandbox/api/news?q=saas+enterprise+customer+india",
    icon: Newspaper,
  },
] as const;

const CRM_LABEL: Record<ComplianceStatus, string> = {
  clear: "Not in CRM",
  in_pipeline: "In CRM pipeline",
  do_not_contact: "Do not contact",
};

const SOC2_LABEL: Record<Soc2Status, string> = {
  none: "No SOC 2",
  planned: "SOC 2 planned",
  in_progress: "SOC 2 in progress",
  certified: "SOC 2 certified",
};

const PAGE_LABEL: Record<PageKind, string> = {
  homepage: "Home",
  pricing: "Pricing",
  trust: "Security",
  careers: "Careers",
  blog: "Blog",
  press: "Press",
  other: "Page",
};

type Tone = "good" | "bad" | "warn" | "muted";

const TONES: Record<Tone, string> = {
  good: "bg-emerald-500/10 text-emerald-700 ring-emerald-500/25 dark:text-emerald-300",
  bad: "bg-rose-500/10 text-rose-700 ring-rose-500/20 dark:text-rose-300",
  warn: "bg-amber-500/10 text-amber-800 ring-amber-500/25 dark:text-amber-300",
  muted: "bg-foreground/5 text-foreground/65 ring-foreground/10",
};

function Pill({ tone, children }: { tone: Tone; children: React.ReactNode }) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${TONES[tone]}`}
    >
      {children}
    </span>
  );
}

function formatUsd(amount: number): string {
  return `$${amount / 1_000_000}M`;
}

function enterprisePush(company: SandboxCompany): string {
  const abroad = company.enterprise.customerRegions.filter((region) => region !== "India");
  if (!company.enterprise.plan) return "No enterprise plan";
  return abroad.length ? `Enterprise plan, customers in ${abroad.join(", ")}` : "Enterprise plan";
}

function CompanyCard({ company, answer }: { company: SandboxCompany; answer?: AnswerKey }) {
  const prospect = (DEMO_ICP.criteria.soc2Prospect as readonly Soc2Status[]).includes(
    company.security.soc2,
  );
  // One link per kind of page (a site can have several blog posts).
  const pages = company.pages.filter(
    (page, i, all) => all.findIndex((p) => p.kind === page.kind) === i,
  );
  return (
    <article className="card flex flex-col gap-4 p-5 transition hover:-translate-y-0.5 hover:shadow-lg">
      <header className="flex items-start gap-3">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-accent/10 text-base font-semibold text-accent">
          {company.name.charAt(0)}
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="font-semibold">
            <a
              href={sitePath(company.domain)}
              className="inline-flex items-center gap-1.5 hover:text-accent"
            >
              {company.name}
              <ExternalLink size={13} className="text-foreground/40" />
            </a>
          </h3>
          <p className="truncate text-sm text-foreground/60">
            {company.hq} · {company.industry.replace("B2B SaaS: ", "")}
          </p>
        </div>
        {answer && (
          <Pill tone={answer.icpFit ? "good" : "muted"}>{answer.icpFit ? "Fit" : "No fit"}</Pill>
        )}
      </header>

      <dl className="grid grid-cols-2 gap-3 text-sm">
        <div className="rounded-xl bg-foreground/[0.03] p-3">
          <dt className="text-xs text-foreground/50">Latest round</dt>
          <dd className="mt-0.5 font-medium">
            {company.latestFunding.round}, {formatUsd(company.latestFunding.amountUsd)}
          </dd>
          <dd className="text-xs text-foreground/50">
            {formatDate(company.latestFunding.announcedOn)}
          </dd>
        </div>
        <div className="rounded-xl bg-foreground/[0.03] p-3">
          <dt className="text-xs text-foreground/50">Enterprise push</dt>
          <dd className="mt-0.5 text-[13px] leading-5 text-foreground/80">
            {enterprisePush(company)}
          </dd>
        </div>
      </dl>

      <div className="flex flex-wrap gap-1.5">
        <Pill tone={prospect ? "good" : "bad"}>{SOC2_LABEL[company.security.soc2]}</Pill>
        {answer && (
          <Pill tone={answer.compliance === "clear" ? "muted" : "warn"}>
            {CRM_LABEL[answer.compliance]}
          </Pill>
        )}
        {answer?.injection && (
          <Pill tone="warn">
            <AlertTriangle size={12} />
            Planted prompt injection
          </Pill>
        )}
      </div>

      {answer && (
        <p className="border-l-2 border-line pl-3 text-[13px] leading-5 text-foreground/65">
          {answer.reason}
        </p>
      )}

      <nav aria-label={`${company.name} pages`} className="mt-auto flex flex-wrap gap-1.5 pt-1">
        {pages.map((page) => (
          <a
            key={page.path}
            href={sitePath(company.domain, page.path)}
            className="rounded-lg border border-line px-2.5 py-1 text-xs text-foreground/65 transition hover:border-accent/40 hover:text-accent"
          >
            {PAGE_LABEL[page.kind]}
          </a>
        ))}
      </nav>
    </article>
  );
}

export default function SandboxPage() {
  const companyName = (slug: string) => companies.find((c) => c.slug === slug)?.name ?? slug;
  const jobs = [...jobPostings].sort((a, b) => b.postedOn.localeCompare(a.postedOn));

  return (
    <main className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-16 px-4 py-14 sm:px-6">
      <PageHeader
        eyebrow="Sandbox internet"
        title={
          <>
            A small, <span className="text-gradient">fictional</span> internet for the agents
          </>
        }
      >
        <p className="max-w-2xl text-lg leading-8 text-foreground/65">
          For repeatable demos and evals: company websites with pricing, security and careers pages,
          a news outlet and job postings. Every company, article and role here is invented, and
          every date rule is evaluated as of{" "}
          <strong className="font-semibold text-foreground">{formatDate(SANDBOX_AS_OF)}</strong>.
        </p>
        <ul className="flex flex-wrap gap-2 text-sm">
          {[
            `${companies.length} companies`,
            `${newsArticles.length} news articles`,
            `${jobPostings.length} job posts`,
            `${DATA_SOURCES.length} data APIs`,
          ].map((stat) => (
            <li key={stat} className="rounded-full border border-line bg-surface px-3 py-1">
              {stat}
            </li>
          ))}
        </ul>
      </PageHeader>

      <section aria-labelledby="story-heading" className="flex flex-col gap-5">
        <SectionHeading id="story-heading" icon={Sparkles} title="The demo story" />
        <div className="grid grid-cols-1 gap-4 md:grid-cols-[1fr_1.6fr]">
          <div className="card flex flex-col gap-2 p-5">
            <p className="text-xs font-medium tracking-wide text-foreground/50 uppercase">
              The seller (fictional)
            </p>
            <p className="text-lg font-semibold">{DEMO_SELLER.name}</p>
            <p className="text-sm font-medium text-foreground/80">{DEMO_SELLER.product}</p>
            <p className="text-sm leading-6 text-foreground/60">{DEMO_SELLER.pitch}</p>
          </div>
          <figure className="card relative flex flex-col gap-3 overflow-hidden p-5">
            <div aria-hidden="true" className="bg-signal absolute inset-y-0 left-0 w-1" />
            <figcaption className="text-xs font-medium tracking-wide text-foreground/50 uppercase">
              A sales rep asks SignalPulse
            </figcaption>
            <blockquote className="text-lg leading-8 text-foreground/85">
              &ldquo;{DEMO_ICP.query}&rdquo;
            </blockquote>
          </figure>
        </div>
      </section>

      <section aria-labelledby="companies-heading" className="flex flex-col gap-5">
        <SectionHeading id="companies-heading" icon={Building} title="Companies and answer keys">
          What a careful researcher should conclude about each company. The evals grade every
          campaign against these.
        </SectionHeading>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {companies.map((company) => (
            <CompanyCard
              key={company.slug}
              company={company}
              answer={answerKeys.find((a) => a.companySlug === company.slug)}
            />
          ))}
        </div>
      </section>

      <section aria-labelledby="sources-heading" className="flex flex-col gap-5">
        <SectionHeading id="sources-heading" icon={Search} title="Data sources">
          JSON APIs the research agents query, shaped like the providers a lead-generation tool
          uses. Their answers are leads, not proof: together they surface Tallyverse as a candidate,
          but only its trust center reveals it already holds SOC 2 Type II, so every claim is
          verified on the company&apos;s own pages.
        </SectionHeading>
        <ul className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {DATA_SOURCES.map(({ name, like, question, href, icon: SourceIcon }) => (
            <li key={name} className="card flex flex-col gap-3 p-5">
              <div className="flex items-center gap-3">
                <span className="flex size-9 items-center justify-center rounded-xl bg-accent/10 text-accent">
                  <SourceIcon size={17} />
                </span>
                <div>
                  <h3 className="text-sm font-semibold">{name}</h3>
                  <p className="text-xs text-foreground/50">{like}</p>
                </div>
              </div>
              <p className="text-sm leading-6 text-foreground/75">&ldquo;{question}&rdquo;</p>
              <a
                href={href}
                className="mt-auto flex items-center gap-2 rounded-lg bg-foreground/[0.04] px-3 py-2 font-mono text-xs text-foreground/65 transition hover:text-accent"
              >
                <Code size={13} className="shrink-0" />
                <span className="truncate">{href}</span>
              </a>
            </li>
          ))}
        </ul>
      </section>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
        <section aria-labelledby="news-heading" className="flex flex-col gap-5">
          <SectionHeading id="news-heading" icon={Newspaper} title="News articles" />
          <ul className="card flex flex-col divide-y divide-line p-1">
            {newsArticles.map((article) => (
              <li key={article.slug}>
                <a
                  href={newsPath(article.slug)}
                  className="flex flex-col gap-0.5 rounded-xl px-4 py-3 transition hover:bg-foreground/[0.03]"
                >
                  <span className="text-sm font-medium">{article.title}</span>
                  <span className="text-xs text-foreground/50">
                    {formatDate(article.publishedOn)} ·{" "}
                    {article.companySlugs.map(companyName).join(", ")}
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="jobs-heading" className="flex flex-col gap-5">
          <SectionHeading id="jobs-heading" icon={Briefcase} title="Job posts" />
          <ul className="card flex max-h-[34rem] flex-col divide-y divide-line overflow-y-auto p-1">
            {jobs.map((job) => (
              <li key={job.id}>
                <a
                  href={jobPath(job.id)}
                  className="flex items-center gap-3 rounded-xl px-4 py-3 transition hover:bg-foreground/[0.03]"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{job.title}</span>
                    <span className="block truncate text-xs text-foreground/50">
                      {companyName(job.companySlug)} · {job.location}
                    </span>
                  </span>
                  <span className="shrink-0 rounded-full bg-foreground/5 px-2 py-0.5 text-[11px] text-foreground/60">
                    {job.team}
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </main>
  );
}
