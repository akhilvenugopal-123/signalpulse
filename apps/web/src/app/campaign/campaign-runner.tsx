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
      return <span className="text-rose-700 dark:text-rose-300">{run.error}</span>;
  }
}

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
          readOnly={replay}
          aria-describedby={replay ? "replay-note" : undefined}
          className="w-full resize-y rounded-md border border-foreground/15 bg-transparent p-3 text-sm leading-6 outline-none focus:border-foreground/40 disabled:opacity-60"
        />
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <label className="flex items-center gap-2 text-sm text-foreground/80">
            <input
              type="checkbox"
              checked={drill}
              onChange={(e) => setDrill(e.target.checked)}
              disabled={running || replay}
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

      {reviewing && awaiting.length > 0 && (
        <div className="sticky top-2 z-10 flex flex-wrap items-center gap-3 rounded-lg border border-amber-500/40 bg-background/95 p-3 text-sm shadow-sm backdrop-blur">
          <span className="font-medium">Your review</span>
          <span className="text-foreground/60">
            {decided} of {awaiting.length} {awaiting.length === 1 ? "email" : "emails"} decided
          </span>
          <button
            type="button"
            onClick={sendDecisions}
            disabled={decided < awaiting.length}
            className="ml-auto rounded-md bg-foreground px-4 py-2 text-sm font-medium text-background hover:opacity-90 disabled:opacity-40"
          >
            Send decisions
          </button>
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

        <aside className="flex flex-col gap-6 lg:sticky lg:top-4">
          <ReviewQueue
            refreshKey={`${run.runId}:${run.status}`}
            openThread={reviewing ? run.threadId : undefined}
            onOpen={reopen}
            disabled={running}
          />
          <MemoryPanel refreshKey={`${run.runId}:${run.status}`} learned={view?.memory?.learned} />
          <section aria-labelledby="activity-heading" className="flex flex-col gap-3">
            <h2 id="activity-heading" className="text-lg font-medium">
              Activity
            </h2>
            <ActivityFeed feed={run.feed} leads={view?.leads ?? {}} />
          </section>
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
          {view.mailbox && (
            <a href={view.mailbox} target="_blank" rel="noreferrer" className="underline">
              Test inbox
            </a>
          )}
          <span>thread {run.threadId}</span>
        </footer>
      )}
    </div>
  );
}
