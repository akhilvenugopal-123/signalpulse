/**
 * Renders the landing page at /: what SignalPulse does (with a preview of a finished campaign),
 * how a campaign runs, the AI concepts it shows, the 8-day build log, and the way in: run a
 * campaign, watch the demo, or explore the sandbox.
 */
import { answerKeys, companies, DEMO_ICP, DEMO_SELLER } from "@signalpulse/sandbox";
import Link from "next/link";
import type { ComponentType, SVGProps } from "react";

import {
  Activity,
  ArrowLeftRight,
  ArrowRight,
  Lightbulb,
  Check,
  Database,
  Eye,
  FileCheck,
  Gauge,
  Globe,
  Mail,
  Network,
  Play,
  Plug,
  Refresh,
  Search,
  ShieldCheck,
  Sparkles,
  UserCheck,
} from "@/components/icons";
import { DEMO_VIDEO_URL } from "@/components/links";
import { buttonGhost, buttonPrimary, buttonSecondary, Eyebrow } from "@/components/ui";
import { REPLAY } from "@/lib/mode";

type Icon = ComponentType<SVGProps<SVGSVGElement> & { size?: number }>;

const STEPS: { title: string; text: string; icon: Icon }[] = [
  {
    title: "Understand the request",
    text: "An ICP parser turns the rep's sentence into a validated ideal customer profile.",
    icon: Sparkles,
  },
  {
    title: "Find the companies",
    text: "A prospector searches over MCP, skips CRM accounts and asks a compliance agent over A2A.",
    icon: Search,
  },
  {
    title: "Research in parallel",
    text: "One researcher per company reads its pages. Every claim must quote the page it cites.",
    icon: Network,
  },
  {
    title: "Score the leads",
    text: "A fixed rubric in code: a verified SOC 2 rules a company out, whatever its score.",
    icon: Gauge,
  },
  {
    title: "Write and critique",
    text: "The copywriter cites the closest customer story; a critic sends weak drafts back.",
    icon: Refresh,
  },
  {
    title: "You approve",
    text: "The run pauses until you approve, edit or reject each email. Your edits are remembered.",
    icon: UserCheck,
  },
];

const CONCEPTS: { title: string; text: string; icon: Icon }[] = [
  {
    title: "Multi-agent orchestration",
    text: "A LangGraph supervisor routes eight workers; researchers run in parallel.",
    icon: Network,
  },
  {
    title: "Tool use over MCP",
    text: "Five research tools served by an MCP server; the agent lists them, never imports them.",
    icon: Plug,
  },
  {
    title: "Agent-to-agent (A2A)",
    text: "A separate compliance agent with an agent card, asked before anyone is contacted.",
    icon: ArrowLeftRight,
  },
  {
    title: "Grounding",
    text: "A claim survives only if its quote is on the page it cites, read during the run.",
    icon: FileCheck,
  },
  {
    title: "Prompt-injection defense",
    text: "Hidden text stripped, tool output fenced as untrusted, planted claims caught.",
    icon: ShieldCheck,
  },
  {
    title: "Hybrid RAG",
    text: "pgvector and full-text search, merged with rank fusion, then reranked by a model.",
    icon: Database,
  },
  {
    title: "Reflection",
    text: "A copywriter drafts, a critic reviews against rules and a rubric, the draft improves.",
    icon: Refresh,
  },
  {
    title: "Human in the loop",
    text: "A LangGraph interrupt pauses for approval; a Postgres checkpointer keeps it for days.",
    icon: UserCheck,
  },
  {
    title: "Long-term memory",
    text: "The rep's edits and rejections become preferences the next campaign follows.",
    icon: Lightbulb,
  },
  {
    title: "Live agent UI",
    text: "AG-UI events over Server-Sent Events: lead cards and a feed update as agents work.",
    icon: Activity,
  },
  {
    title: "Evals in CI",
    text: "12 metrics graded against answer keys; CI replays a recorded run through the pipeline.",
    icon: Gauge,
  },
  {
    title: "Observability",
    text: "Every run traced in Langfuse: agents, tools, model calls and guardrails.",
    icon: Eye,
  },
];

const BUILD_LOG = [
  "Foundations: repo, Postgres + pgvector, sandbox internet, LLM layer",
  "MCP research server (sandbox mode)",
  "Research agent: LangGraph + MCP, injection defense, grounding, Langfuse",
  "Multi-agent pipeline (supervisor, ReAct workers) and eval v0",
  "RAG: case studies, hybrid search, reranking, critic loop",
  "Live agent stream (AG-UI) and lead cards",
  "Human approval queue and memory",
  "A2A compliance agent and evals in CI",
  "Deploy (Vercel + Neon) with replay mode",
  "Demo video",
] as const;

/** How the demo campaign ends for each sandbox company, from the answer keys. */
function outcomes() {
  return companies.map((company) => {
    const key = answerKeys.find((k) => k.companySlug === company.slug);
    const hasSoc2 = ["certified", "in_progress"].includes(company.security.soc2);
    const status =
      key && key.compliance !== "clear"
        ? { label: "Skipped: in CRM", tone: "muted" as const }
        : key?.icpFit
          ? { label: "Qualified", tone: "good" as const }
          : { label: hasSoc2 ? "Has SOC 2" : "Not a fit", tone: "bad" as const };
    return { company, status, injection: Boolean(key?.injection) };
  });
}

const TONE = {
  good: "bg-emerald-500/10 text-emerald-700 ring-emerald-500/25 dark:text-emerald-300",
  bad: "bg-rose-500/10 text-rose-700 ring-rose-500/20 dark:text-rose-300",
  muted: "bg-foreground/5 text-foreground/60 ring-foreground/10",
};

function CampaignPreview() {
  const rows = outcomes();
  const qualified = rows.filter((r) => r.status.tone === "good").length;
  return (
    <div className="card relative overflow-hidden p-0" aria-label="Preview of a finished campaign">
      <div className="flex items-center gap-2 border-b border-line px-4 py-3">
        <span className="size-2.5 rounded-full bg-rose-400/70" />
        <span className="size-2.5 rounded-full bg-amber-400/70" />
        <span className="size-2.5 rounded-full bg-emerald-400/70" />
        <span className="ml-2 truncate font-mono text-xs text-foreground/50">
          campaign · {DEMO_SELLER.name}
        </span>
      </div>
      <div className="flex flex-col gap-4 p-4 sm:p-5">
        <p className="rounded-xl border border-line bg-foreground/[0.02] p-3 text-[13px] leading-5 text-foreground/75">
          {DEMO_ICP.query.split(". ")[0]}.
        </p>
        <ul className="flex flex-col divide-y divide-line">
          {rows.map(({ company, status, injection }) => (
            <li key={company.slug} className="flex items-center gap-3 py-2.5">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-foreground/[0.05] text-xs font-semibold text-foreground/70">
                {company.name.charAt(0)}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{company.name}</span>
                <span className="block truncate text-xs text-foreground/50">{company.hq}</span>
              </span>
              {injection && (
                <span
                  title="A planted prompt injection was blocked"
                  className="hidden items-center gap-1 rounded-full bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-700 ring-1 ring-amber-500/25 ring-inset sm:inline-flex dark:text-amber-300"
                >
                  <ShieldCheck size={12} />
                  Injection blocked
                </span>
              )}
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset ${TONE[status.tone]}`}
              >
                {status.label}
              </span>
            </li>
          ))}
        </ul>
        <div className="flex items-center gap-2 rounded-xl bg-accent/[0.08] px-3 py-2.5 text-[13px] text-foreground/80">
          <Mail size={15} className="text-accent" />
          {qualified} emails drafted, waiting for your approval
        </div>
      </div>
    </div>
  );
}

export default function Home() {
  return (
    <main className="flex flex-1 flex-col">
      {/* Hero */}
      <section className="relative overflow-hidden">
        <div
          aria-hidden="true"
          className="bg-grid absolute inset-0 -z-10 [mask-image:radial-gradient(70%_60%_at_50%_0%,black,transparent)]"
        />
        <div className="mx-auto grid w-full max-w-7xl grid-cols-1 items-center gap-12 px-4 pt-16 pb-20 sm:px-6 lg:grid-cols-[1.05fr_1fr] lg:pt-24">
          <div className="flex flex-col gap-6">
            <Eyebrow>AI agents with a human in the loop</Eyebrow>
            <h1 className="text-4xl font-semibold tracking-tight text-balance sm:text-5xl lg:text-[3.4rem] lg:leading-[1.05]">
              Find the right accounts. Prove every signal.{" "}
              <span className="text-gradient">Send only what you approve.</span>
            </h1>
            <p className="max-w-xl text-lg leading-8 text-foreground/65">
              SignalPulse is an account research and outreach copilot. Give it an ideal customer
              profile: agents find matching companies, verify every buying signal against its
              source, and draft grounded emails that wait for your approval.
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <Link href="/campaign" className={buttonPrimary}>
                <Play size={15} />
                Run a campaign
              </Link>
              <a href={DEMO_VIDEO_URL} target="_blank" rel="noreferrer" className={buttonSecondary}>
                Watch the 2.5-minute demo
              </a>
              <Link href="/sandbox" className={buttonGhost}>
                <Globe size={15} />
                Explore the sandbox
              </Link>
            </div>
            <ul className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-foreground/55">
              {[
                REPLAY ? "No sign-up, no API key" : "Runs on free models",
                "Fictional companies only",
                "Nothing sent without approval",
              ].map((item) => (
                <li key={item} className="flex items-center gap-1.5">
                  <Check size={14} className="text-emerald-500" />
                  {item}
                </li>
              ))}
            </ul>
          </div>
          <CampaignPreview />
        </div>
      </section>

      {/* How a campaign runs */}
      <section aria-labelledby="steps-heading" className="border-t border-line bg-surface/40">
        <div className="mx-auto flex w-full max-w-7xl flex-col gap-10 px-4 py-20 sm:px-6">
          <div className="flex max-w-2xl flex-col gap-3">
            <p className="text-sm font-medium text-accent">How it works</p>
            <h2 id="steps-heading" className="text-3xl font-semibold tracking-tight text-balance">
              From one sentence to an approved email
            </h2>
            <p className="text-foreground/65">
              {DEMO_SELLER.name} (fictional) sells SOC 2 compliance automation. A sales rep
              describes who to find; a team of agents does the rest, in the open.
            </p>
          </div>
          <ol className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {STEPS.map(({ title, text, icon: StepIcon }, i) => (
              <li key={title} className="card flex flex-col gap-3 p-5">
                <div className="flex items-center justify-between">
                  <span className="flex size-10 items-center justify-center rounded-xl bg-accent/10 text-accent">
                    <StepIcon size={19} />
                  </span>
                  <span className="font-mono text-xs text-foreground/35">
                    {String(i + 1).padStart(2, "0")}
                  </span>
                </div>
                <h3 className="font-semibold">{title}</h3>
                <p className="text-sm leading-6 text-foreground/65">{text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* What it shows */}
      <section aria-labelledby="concepts-heading">
        <div className="mx-auto flex w-full max-w-7xl flex-col gap-10 px-4 py-20 sm:px-6">
          <div className="flex max-w-2xl flex-col gap-3">
            <p className="text-sm font-medium text-accent">What&apos;s inside</p>
            <h2
              id="concepts-heading"
              className="text-3xl font-semibold tracking-tight text-balance"
            >
              Twelve AI engineering patterns, working together
            </h2>
            <p className="text-foreground/65">
              Each one is real code, tested, and visible while a campaign runs.
            </p>
          </div>
          <ul className="grid grid-cols-1 gap-px overflow-hidden rounded-2xl border border-line bg-line sm:grid-cols-2 lg:grid-cols-4">
            {CONCEPTS.map(({ title, text, icon: ConceptIcon }) => (
              <li
                key={title}
                className="group flex flex-col gap-3 bg-surface p-5 transition hover:bg-foreground/[0.02]"
              >
                <ConceptIcon
                  size={20}
                  className="text-foreground/50 transition group-hover:text-accent"
                />
                <h3 className="text-sm font-semibold">{title}</h3>
                <p className="text-[13px] leading-5 text-foreground/60">{text}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Build log and call to action */}
      <section aria-labelledby="build-heading" className="border-t border-line bg-surface/40">
        <div className="mx-auto grid w-full max-w-7xl grid-cols-1 gap-10 px-4 py-20 sm:px-6 lg:grid-cols-[1fr_1.1fr]">
          <div className="flex flex-col gap-4">
            <p className="text-sm font-medium text-accent">Build log</p>
            <h2 id="build-heading" className="text-3xl font-semibold tracking-tight">
              Built in an 8-day sprint
            </h2>
            <p className="text-foreground/65">
              Each step shipped as its own pull request with tests, an eval, and a written story of
              what was built and why.
            </p>
            <div className="card mt-4 flex flex-col gap-4 p-6">
              <h3 className="text-lg font-semibold">See it run end to end</h3>
              <p className="text-sm leading-6 text-foreground/65">
                Watch agents research each company in parallel, block a planted prompt injection,
                and draft emails that wait for your approval.
              </p>
              <div className="flex flex-wrap gap-3">
                <Link href="/campaign" className={buttonPrimary}>
                  Open the campaign
                  <ArrowRight size={15} />
                </Link>
                <Link href="/sandbox" className={buttonSecondary}>
                  Browse the sandbox
                </Link>
              </div>
            </div>
          </div>
          <ol className="card flex flex-col p-2">
            {BUILD_LOG.map((step, i) => (
              <li key={step} className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm">
                <span className="bg-signal flex size-6 shrink-0 items-center justify-center rounded-full text-white">
                  <Check size={13} strokeWidth={2.5} />
                </span>
                <span className="font-mono text-xs text-foreground/40">
                  {String(i + 1).padStart(2, "0")}
                </span>
                <span className="text-foreground/80">{step}</span>
                <span className="sr-only">(done)</span>
              </li>
            ))}
          </ol>
        </div>
      </section>
    </main>
  );
}
