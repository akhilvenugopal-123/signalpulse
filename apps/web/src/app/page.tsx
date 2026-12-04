/**
 * Renders the landing page at / (http://localhost:3000): the SignalPulse intro, the "Build plan"
 * checklist, the "Run a campaign" and "Browse the sandbox internet" buttons and the model
 * providers footer.
 */
import { PROVIDER_IDS } from "@signalpulse/llm";
import Link from "next/link";

const BUILD_STEPS = [
  { label: "Foundations: repo, Postgres + pgvector, sandbox internet, LLM layer", done: true },
  { label: "MCP research server (sandbox mode)", done: true },
  { label: "Research agent: LangGraph + MCP, injection defense, grounding, Langfuse", done: true },
  { label: "Multi-agent pipeline (supervisor, ReAct workers) and eval v0", done: true },
  { label: "RAG: case studies, hybrid search, reranking, critic loop", done: true },
  { label: "Live agent stream (AG-UI) and lead cards", done: true },
  { label: "Human approval queue and memory", done: false },
  { label: "A2A compliance agent and evals in CI", done: false },
  { label: "Deploy (Vercel + Neon) with replay mode", done: false },
  { label: "Demo video", done: false },
] as const;

export default function Home() {
  const completed = BUILD_STEPS.filter((step) => step.done).length;

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-10 px-4 py-16 sm:px-6">
      <header className="flex flex-col gap-3">
        <p className="font-mono text-xs uppercase tracking-widest text-foreground/60">
          SignalPulse
        </p>
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
          Account research and outreach copilot
        </h1>
        <p className="text-base leading-7 text-foreground/70">
          Finds companies that match your ideal customer profile, verifies every buying signal
          against its source, drafts grounded outreach, and waits for a human to approve it.
        </p>
      </header>

      <section aria-labelledby="progress-heading" className="flex flex-col gap-4">
        <div className="flex items-baseline justify-between">
          <h2 id="progress-heading" className="text-lg font-medium">
            Build plan
          </h2>
          <span className="font-mono text-sm text-foreground/60">
            {completed}/{BUILD_STEPS.length}
          </span>
        </div>
        <ol className="flex flex-col divide-y divide-foreground/10 rounded-lg border border-foreground/10">
          {BUILD_STEPS.map((step, index) => (
            <li key={step.label} className="flex items-center gap-3 px-4 py-3 text-sm">
              <span
                aria-hidden="true"
                className={
                  step.done
                    ? "flex size-5 items-center justify-center rounded-full bg-foreground text-xs text-background"
                    : "flex size-5 items-center justify-center rounded-full border border-foreground/25 text-xs text-foreground/50"
                }
              >
                {step.done ? "✓" : index + 1}
              </span>
              <span className={step.done ? "" : "text-foreground/70"}>{step.label}</span>
              <span className="sr-only">{step.done ? "(done)" : "(pending)"}</span>
            </li>
          ))}
        </ol>
      </section>

      <div className="flex flex-wrap gap-3">
        <Link
          href="/campaign"
          className="rounded-md bg-foreground px-4 py-2 text-sm font-medium text-background hover:opacity-90"
        >
          Run a campaign →
        </Link>
        <a
          href="/sandbox"
          className="rounded-md border border-foreground/15 px-4 py-2 text-sm font-medium hover:bg-foreground/5"
        >
          Browse the sandbox internet →
        </a>
      </div>

      <footer className="font-mono text-xs text-foreground/50">
        Model providers: {PROVIDER_IDS.join(" · ")}
      </footer>
    </main>
  );
}
