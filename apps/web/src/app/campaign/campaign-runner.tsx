"use client";

/**
 * Starts a campaign and shows it live. It's a plain AG-UI client: it POSTs a RunAgentInput to
 * /api/agent/campaign, reads the Server-Sent Events stream, and folds each event into the run
 * state (reduceRun): the shared state becomes the lead cards, the rest becomes the feed.
 *
 * Human in the loop: the run pauses with one AG-UI interrupt per email. The rep answers each on
 * its card, then "Send decisions" starts a new run on the same thread with the answers as
 * resume entries; the agents send what was approved and learn from what was changed.
 */
import { EventType, type Event as AguiEvent } from "@ag-ui/core";
import {
  IDLE_RUN,
  readSse,
  reduceRun,
  resumeEntries,
  type ApprovalAnswer,
  type RunState,
} from "@signalpulse/agents/agui/client";
import { useEffect, useReducer, useRef, useState, type FormEvent } from "react";

import { Activity, Play, Search, Stop } from "@/components/icons";
import { buttonPrimary, buttonSecondary } from "@/components/ui";

import { ActivityFeed } from "./activity-feed";
import { LeadCard } from "./lead-card";
import { MemoryPanel } from "./memory-panel";
import { ReviewQueue } from "./review-queue";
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
    case "awaiting_approval":
      return (
        <>
          Waiting for your review: approve, edit or reject each email below. Nothing is sent until
          you do.
        </>
      );
    case "done":
      if (summary?.emailsSent !== undefined) {
        return (
          <>
            Review done · {summary.emailsSent} sent · {summary.emailsRejected ?? 0} rejected
          </>
        );
      }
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
      return <span className="wrap-anywhere text-rose-700 dark:text-rose-300">{run.error}</span>;
  }
}

const STATUS_DOT: Record<RunState["status"], string> = {
  idle: "bg-foreground/30",
  running: "bg-sky-500",
  awaiting_approval: "bg-amber-500",
  done: "bg-emerald-500",
  cancelled: "bg-foreground/30",
  failed: "bg-rose-500",
};

export function CampaignRunner({
  defaultRequest,
  replay = false,
}: {
  defaultRequest: string;
  /** The hosted demo replays a recording of the default request, with the drill on. */
  replay?: boolean;
}) {
  const [request, setRequest] = useState(defaultRequest);
  const [drill, setDrill] = useState(true);
  const [run, dispatch] = useReducer(reduceRun, IDLE_RUN);
  const [elapsed, setElapsed] = useState(0);
  /** The rep's answers, by interrupt id, while the run waits for them. */
  const [answers, setAnswers] = useState<Record<string, ApprovalAnswer>>({});
  const stopper = useRef<AbortController | null>(null);
  const running = run.status === "running";
  const reviewing = run.status === "awaiting_approval";

  const startedAt = run.startedAt;
  useEffect(() => {
    if (!running || startedAt === undefined) return;
    const timer = setInterval(() => setElapsed(Math.round((Date.now() - startedAt) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [running, startedAt]);

  /** Runs the agent once (a new campaign, or a resume) and folds its events into the page. */
  async function stream(input: Record<string, unknown> & { threadId: string; runId: string }) {
    const controller = new AbortController();
    stopper.current = controller;
    setElapsed(0);
    const fail = (message: string) => dispatch({ type: EventType.RUN_ERROR, message });
    let ended = false;
    try {
      const response = await fetch("/api/agent/campaign", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
        signal: controller.signal,
        body: JSON.stringify({ state: {}, tools: [], context: [], messages: [], ...input }),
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
        dispatch({
          type: EventType.RUN_FINISHED,
          threadId: input.threadId,
          runId: input.runId,
          outcome: { type: "cancelled" },
        });
      } else {
        fail(error instanceof Error ? error.message : String(error));
      }
    } finally {
      stopper.current = null;
    }
  }

  function start(event: FormEvent) {
    event.preventDefault();
    setAnswers({});
    void stream({
      threadId: crypto.randomUUID(),
      runId: crypto.randomUUID(),
      messages: [{ id: crypto.randomUUID(), role: "user", content: request }],
      forwardedProps: { drill },
    });
  }

  const view = run.view;
  const leads = view?.order.map((domain) => view.leads[domain]!).filter(Boolean) ?? [];
  /** The emails the rep can decide on: waiting, with someone to send them to. */
  const awaiting = reviewing
    ? leads.flatMap((lead) => {
        const approval = lead.email?.approval;
        return approval?.status === "pending" && approval.to && approval.interruptId
          ? [approval.interruptId]
          : [];
      })
    : [];
  const decided = awaiting.filter((id) => answers[id]).length;

  /** Shows a campaign from the approval queue again, with its questions. */
  function reopen(threadId: string) {
    setAnswers({});
    void stream({ threadId, runId: crypto.randomUUID(), forwardedProps: { reopen: true } });
  }

  function sendDecisions() {
    if (!run.threadId) return;
    const given = Object.fromEntries(awaiting.map((id) => [id, answers[id]!]));
    void stream({
      threadId: run.threadId,
      runId: crypto.randomUUID(),
      ...(run.runId && { parentRunId: run.runId }),
      resume: resumeEntries(given),
    });
  }

  return (
    <div className="flex flex-col gap-6">
      <form onSubmit={start} className="card flex flex-col gap-4 p-5">
        <label htmlFor="request" className="text-sm font-semibold">
          What should the agents find?
        </label>
        <textarea
          id="request"
          value={request}
          onChange={(e) => setRequest(e.target.value)}
          rows={3}
          maxLength={2000}
          disabled={running}
          readOnly={replay}
          aria-describedby={replay ? "replay-note" : undefined}
          className="w-full resize-y rounded-xl border border-line bg-foreground/[0.02] p-3.5 text-[15px] leading-7 transition outline-none focus:border-accent/50 focus:bg-transparent focus:ring-4 focus:ring-accent/10 disabled:opacity-60"
        />
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <label className="flex cursor-pointer items-center gap-3 text-sm text-foreground/75">
            <input
              type="checkbox"
              role="switch"
              checked={drill}
              onChange={(e) => setDrill(e.target.checked)}
              disabled={running || replay}
              className="peer sr-only"
            />
            <span
              aria-hidden="true"
              className="relative h-5 w-9 shrink-0 rounded-full bg-foreground/15 transition peer-checked:bg-accent peer-focus-visible:ring-2 peer-focus-visible:ring-accent peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-background peer-disabled:opacity-50 after:absolute after:top-0.5 after:left-0.5 after:size-4 after:rounded-full after:bg-white after:shadow after:transition peer-checked:after:translate-x-4"
            />
            Injection drill: also read the page with a planted prompt injection
          </label>
          <div className="ml-auto flex items-center gap-3">
            {running ? (
              <button
                type="button"
                onClick={() => stopper.current?.abort()}
                className={buttonSecondary}
              >
                <Stop size={14} />
                Stop
              </button>
            ) : (
              <button type="submit" disabled={!request.trim()} className={buttonPrimary}>
                <Play size={14} />
                {reviewing ? "Start a new campaign" : "Run campaign"}
              </button>
            )}
          </div>
        </div>
        {replay && (
          <p id="replay-note" className="text-xs text-foreground/50">
            Fixed in the hosted demo: it replays a recorded run of this request.
          </p>
        )}
        <p
          className="flex items-center gap-2.5 rounded-xl bg-foreground/[0.03] px-3.5 py-2.5 text-sm text-foreground/70"
          aria-live="polite"
        >
          <span
            aria-hidden="true"
            className={`size-2 shrink-0 rounded-full ${STATUS_DOT[run.status]}`}
          />
          <StatusLine run={run} elapsed={elapsed} />
        </p>
      </form>

      {view?.icp && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium tracking-wider text-foreground/50 uppercase">
            Parsed ICP
          </span>
          {view.icp.map((label) => (
            <Badge key={label} tone="info">
              {label}
            </Badge>
          ))}
        </div>
      )}

      {reviewing && awaiting.length > 0 && (
        // A strip of page background from the header to just below the bar, a little wider
        // than the cards: they scroll out of sight under it, so their borders never run along
        // the bar's edge. The negative margins cancel its padding in the page flow.
        <div className="sticky top-14 z-20 -mx-3 -my-4 bg-[linear-gradient(to_bottom,var(--background)_calc(100%-1rem),transparent)] px-3 py-4">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border border-amber-500/40 bg-surface/90 p-3 pl-4 shadow-lg shadow-amber-500/5 backdrop-blur-xl">
            <span className="flex items-center gap-2 text-sm font-semibold">
              <span className="size-2 rounded-full bg-amber-500" />
              Your review
            </span>
            <span className="flex items-center gap-2 text-sm text-foreground/60">
              <span className="h-1.5 w-24 overflow-hidden rounded-full bg-foreground/10">
                <span
                  className="bg-signal block h-full rounded-full transition-all"
                  style={{ width: `${(decided / awaiting.length) * 100}%` }}
                />
              </span>
              {decided} of {awaiting.length} {awaiting.length === 1 ? "email" : "emails"} decided
            </span>
            <button
              type="button"
              onClick={sendDecisions}
              disabled={decided < awaiting.length}
              className={`${buttonPrimary} ml-auto`}
            >
              Send decisions
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-6 lg:grid-cols-[minmax(0,1fr)_23rem]">
        <section aria-labelledby="leads-heading" className="flex flex-col gap-3">
          <h2 id="leads-heading" className="flex items-center gap-2 text-lg font-semibold">
            Leads
            {leads.length > 0 && (
              <span className="rounded-full bg-foreground/[0.06] px-2 py-0.5 text-xs font-medium text-foreground/60">
                {leads.length}
              </span>
            )}
          </h2>
          {leads.length === 0 ? (
            <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-line px-6 py-14 text-center">
              <span className="flex size-11 items-center justify-center rounded-2xl bg-accent/10 text-accent">
                {running ? <Spinner /> : <Search size={20} />}
              </span>
              <p className="max-w-sm text-sm leading-6 text-foreground/55">
                {running
                  ? "Parsing the request and searching for companies..."
                  : "Companies appear here as the prospector finds them, and fill in as each one is researched, scored and written to."}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-[minmax(0,1fr)] gap-4 xl:grid-cols-2">
              {leads.map((lead) => {
                const interruptId = lead.email?.approval?.interruptId;
                const review =
                  reviewing && interruptId && awaiting.includes(interruptId)
                    ? {
                        answer: answers[interruptId],
                        onAnswer: (answer: ApprovalAnswer | undefined) =>
                          setAnswers((current) => {
                            const next = { ...current };
                            if (answer) next[interruptId] = answer;
                            else delete next[interruptId];
                            return next;
                          }),
                      }
                    : undefined;
                return (
                  <LeadCard
                    key={lead.domain}
                    lead={lead}
                    qualifyAt={view!.qualifyAt}
                    review={review}
                    mailbox={view!.mailbox}
                  />
                );
              })}
            </div>
          )}
        </section>

        {/* While the review bar is pinned (top 4.5rem, ~4.25rem tall), the sidebar
            sticks below it instead of sliding underneath. Its height is capped to the
            space left in the window, and the activity feed scrolls within what remains. */}
        <aside
          className={`flex flex-col gap-4 lg:sticky ${
            reviewing && awaiting.length > 0
              ? "lg:top-[10rem] lg:max-h-[calc(100vh-11rem)]"
              : "lg:top-20 lg:max-h-[calc(100vh-6rem)]"
          }`}
        >
          <ReviewQueue
            refreshKey={`${run.runId}:${run.status}`}
            openThread={reviewing ? run.threadId : undefined}
            onOpen={reopen}
            disabled={running}
          />
          <MemoryPanel refreshKey={`${run.runId}:${run.status}`} learned={view?.memory?.learned} />
          <section
            aria-labelledby="activity-heading"
            className="card flex flex-col gap-3 p-4 lg:min-h-0"
          >
            <h2 id="activity-heading" className="flex items-center gap-2 text-sm font-semibold">
              <Activity size={15} className="text-accent" />
              Activity
              {running && (
                <span className="relative ml-auto flex size-2">
                  <span className="animate-signal absolute inline-flex size-full rounded-full bg-sky-500" />
                  <span className="relative inline-flex size-2 rounded-full bg-sky-500" />
                </span>
              )}
            </h2>
            <ActivityFeed feed={run.feed} leads={view?.leads ?? {}} />
          </section>
        </aside>
      </div>

      {view?.summary && (
        <footer className="flex flex-wrap gap-2 border-t border-line pt-4 font-mono text-xs text-foreground/50">
          <span className="rounded-lg bg-foreground/[0.04] px-2.5 py-1">
            {view.summary.inputTokens.toLocaleString()} in /{" "}
            {view.summary.outputTokens.toLocaleString()} out tokens
          </span>
          {view.summary.campaignId && (
            <span className="rounded-lg bg-foreground/[0.04] px-2.5 py-1">
              saved as campaign {view.summary.campaignId}
            </span>
          )}
          {view.summary.traceUrl && (
            <a
              href={view.summary.traceUrl}
              target="_blank"
              rel="noreferrer"
              className="rounded-lg bg-foreground/[0.04] px-2.5 py-1 hover:text-accent"
            >
              Langfuse trace
            </a>
          )}
          {view.mailbox && (
            <a
              href={view.mailbox}
              target="_blank"
              rel="noreferrer"
              className="rounded-lg bg-foreground/[0.04] px-2.5 py-1 hover:text-accent"
            >
              Test inbox
            </a>
          )}
          <span className="rounded-lg bg-foreground/[0.04] px-2.5 py-1">thread {run.threadId}</span>
        </footer>
      )}
    </div>
  );
}
