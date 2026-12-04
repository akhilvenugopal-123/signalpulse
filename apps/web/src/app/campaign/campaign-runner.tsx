"use client";

/**
 * Starts a campaign and shows it live. It's a plain AG-UI client: it POSTs a RunAgentInput to
 * /api/agent/campaign, reads the Server-Sent Events stream, and folds each event into the run
 * state (reduceRun): the shared state becomes the lead cards, the rest becomes the feed.
 */
import { EventType, type Event as AguiEvent } from "@ag-ui/core";
import { IDLE_RUN, readSse, reduceRun, type RunState } from "@signalpulse/agents/agui/client";
import { useEffect, useReducer, useRef, useState, type FormEvent } from "react";

import { ActivityFeed } from "./activity-feed";
import { LeadCard } from "./lead-card";
import { Badge, Spinner } from "./ui";

function clock(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function StatusLine({ run, elapsed }: { run: RunState; elapsed: number }) {
  const summary = run.view?.summary;
  switch (run.status) {
    case "idle":
      return <>A run takes 3 to 4 minutes on Gemini&apos;s free tier.</>;
    case "running":
      return (
        <span className="flex items-center gap-2">
          <Spinner label="Running" /> Running · {clock(elapsed)} · {run.events} events
        </span>
      );
    case "done":
      return summary ? (
        <>
          Done in {clock(summary.seconds)} · {summary.qualified} qualified · {summary.emailsReady}{" "}
          {summary.emailsReady === 1 ? "email" : "emails"} awaiting approval
          {summary.emailsFlagged > 0 && ` · ${summary.emailsFlagged} flagged`}
        </>
      ) : (
        <>Done.</>
      );
    case "cancelled":
      return <>Stopped. Nothing after the last finished step was saved.</>;
    case "failed":
      return <span className="text-rose-700 dark:text-rose-300">{run.error}</span>;
  }
}

export function CampaignRunner({ defaultRequest }: { defaultRequest: string }) {
  const [request, setRequest] = useState(defaultRequest);
  const [drill, setDrill] = useState(true);
  const [run, dispatch] = useReducer(reduceRun, IDLE_RUN);
  const [elapsed, setElapsed] = useState(0);
  const stopper = useRef<AbortController | null>(null);
  const startedAt = useRef(0);
  const running = run.status === "running";

  useEffect(() => {
    if (!running) return;
    const timer = setInterval(
      () => setElapsed(Math.round((Date.now() - startedAt.current) / 1000)),
      1000,
    );
    return () => clearInterval(timer);
  }, [running]);

  async function start(event: FormEvent) {
    event.preventDefault();
    const controller = new AbortController();
    stopper.current = controller;
    startedAt.current = Date.now();
    setElapsed(0);
    const threadId = crypto.randomUUID();
    const runId = crypto.randomUUID();
    const fail = (message: string) => dispatch({ type: EventType.RUN_ERROR, message });
    let ended = false;

    try {
      const response = await fetch("/api/agent/campaign", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
        signal: controller.signal,
        body: JSON.stringify({
          threadId,
          runId,
          messages: [{ id: crypto.randomUUID(), role: "user", content: request }],
          state: {},
          tools: [],
          context: [],
          forwardedProps: { drill },
        }),
      });
      if (!response.ok || !response.body) {
        const body = (await response.json().catch(() => ({}))) as { error?: string };
        return fail(body.error ?? `The server answered ${response.status}.`);
      }
      for await (const data of readSse(response.body)) {
        const agui = data as AguiEvent;
        ended ||= agui.type === EventType.RUN_FINISHED || agui.type === EventType.RUN_ERROR;
        dispatch(agui);
      }
      if (!ended) fail("The connection closed before the run finished.");
    } catch (error) {
      if (controller.signal.aborted) {
        dispatch({ type: EventType.RUN_FINISHED, threadId, runId, outcome: { type: "cancelled" } });
      } else {
        fail(error instanceof Error ? error.message : String(error));
      }
    } finally {
      stopper.current = null;
    }
  }

  const view = run.view;
  const leads = view?.order.map((domain) => view.leads[domain]!).filter(Boolean) ?? [];

  return (
    <div className="flex flex-col gap-6">
      <form
        onSubmit={start}
        className="flex flex-col gap-3 rounded-lg border border-foreground/15 p-4"
      >
        <label htmlFor="request" className="text-sm font-medium">
          What should the agents find?
        </label>
        <textarea
          id="request"
          value={request}
          onChange={(e) => setRequest(e.target.value)}
          rows={3}
          maxLength={2000}
          disabled={running}
          className="w-full resize-y rounded-md border border-foreground/15 bg-transparent p-3 text-sm leading-6 outline-none focus:border-foreground/40 disabled:opacity-60"
        />
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <label className="flex items-center gap-2 text-sm text-foreground/80">
            <input
              type="checkbox"
              checked={drill}
              onChange={(e) => setDrill(e.target.checked)}
              disabled={running}
              className="size-4 accent-foreground"
            />
            Injection drill (also read the page with a planted prompt injection)
          </label>
          <div className="ml-auto flex items-center gap-3">
            {running ? (
              <button
                type="button"
                onClick={() => stopper.current?.abort()}
                className="rounded-md border border-foreground/20 px-4 py-2 text-sm font-medium hover:bg-foreground/5"
              >
                Stop
              </button>
            ) : (
              <button
                type="submit"
                disabled={!request.trim()}
                className="rounded-md bg-foreground px-4 py-2 text-sm font-medium text-background hover:opacity-90 disabled:opacity-40"
              >
                Run campaign
              </button>
            )}
          </div>
        </div>
        <p className="text-sm text-foreground/60" aria-live="polite">
          <StatusLine run={run} elapsed={elapsed} />
        </p>
      </form>

      {view?.icp && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium uppercase tracking-wider text-foreground/50">
            ICP
          </span>
          {view.icp.map((label) => (
            <Badge key={label} tone="info">
              {label}
            </Badge>
          ))}
        </div>
      )}

      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <section aria-labelledby="leads-heading" className="flex flex-col gap-3">
          <h2 id="leads-heading" className="text-lg font-medium">
            Leads
          </h2>
          {leads.length === 0 ? (
            <p className="rounded-lg border border-dashed border-foreground/15 p-6 text-sm text-foreground/50">
              {running
                ? "Parsing the request and searching for companies..."
                : "Companies appear here as the prospector finds them, and fill in as each one is researched, scored and written to."}
            </p>
          ) : (
            <div className="grid grid-cols-[minmax(0,1fr)] gap-4 xl:grid-cols-2">
              {leads.map((lead) => (
                <LeadCard key={lead.domain} lead={lead} qualifyAt={view!.qualifyAt} />
              ))}
            </div>
          )}
        </section>

        <aside
          aria-labelledby="activity-heading"
          className="flex flex-col gap-3 lg:sticky lg:top-4"
        >
          <h2 id="activity-heading" className="text-lg font-medium">
            Activity
          </h2>
          <ActivityFeed feed={run.feed} leads={view?.leads ?? {}} />
        </aside>
      </div>

      {view?.summary && (
        <footer className="flex flex-wrap gap-x-4 gap-y-1 border-t border-foreground/10 pt-4 font-mono text-xs text-foreground/50">
          <span>
            {view.summary.inputTokens.toLocaleString()} in /{" "}
            {view.summary.outputTokens.toLocaleString()} out tokens
          </span>
          {view.summary.campaignId && <span>saved as campaign {view.summary.campaignId}</span>}
          {view.summary.traceUrl && (
            <a href={view.summary.traceUrl} target="_blank" rel="noreferrer" className="underline">
              Langfuse trace
            </a>
          )}
          <span>run {run.runId}</span>
        </footer>
      )}
    </div>
  );
}
