/**
 * Renders no UI: the campaign agent's AG-UI endpoint. POST an AG-UI RunAgentInput with the rep's
 * request as the last user message; the answer is a Server-Sent Events stream of AG-UI events
 * (run lifecycle, subagents, tool calls, state deltas, messages) that the /campaign page, or
 * any AG-UI client, renders live. `forwardedProps.drill: true` turns on the injection drill.
 *
 * A run that needs the rep's review ends with an "interrupt" outcome. POST again on the same
 * threadId with `resume` entries (one per interrupt: approve, with optional edits, or reject)
 * to continue it: the approved emails are sent and the rest of the run streams as before.
 * `forwardedProps.reopen: true` on a paused thread shows its board and asks again (the queue).
 */
import { contentToText } from "@ag-ui/core";
import { RunAgentInputSchema } from "@ag-ui/core/schemas";
import {
  decisionsFromResume,
  MAX_REQUEST_LENGTH,
  sseStream,
  streamCampaign,
} from "@signalpulse/agents";

import { campaignStreamOptions } from "@/lib/campaign-runtime";
import { REPLAY, REPLAY_REQUEST } from "@/lib/mode";

const sameText = (a: string, b: string) =>
  a.replace(/s+/g, " ").trim().toLowerCase() === b.replace(/s+/g, " ").trim().toLowerCase();

/** A full run takes 3 to 4 minutes on the free model tier. */
export const maxDuration = 300;

/** One run at a time: the free tier's rate limits can't take two, and a demo doesn't need it. */
let activeRun: string | undefined;

function problem(status: number, error: string): Response {
  return Response.json({ error }, { status });
}

async function* releaseWhenDone<T>(events: AsyncIterable<T>, release: () => void) {
  try {
    yield* events;
  } finally {
    release();
  }
}

export async function POST(request: Request): Promise<Response> {
  const parsed = RunAgentInputSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return problem(400, "Expected an AG-UI RunAgentInput.");
  const input = parsed.data;

  // Resuming a run paused for review: the answers are the resume entries.
  const resume = input.resume?.length ? decisionsFromResume(input.resume) : undefined;
  const lastUser = input.messages.findLast((message) => message.role === "user");
  const text = lastUser?.role === "user" ? contentToText(lastUser.content).trim() : "";
  const props = (input.forwardedProps ?? {}) as { drill?: unknown; reopen?: unknown };
  const reopen = !resume && props.reopen === true;
  if (!resume && !reopen && !text) return problem(400, "Send the request as a user message.");
  if (text.length > MAX_REQUEST_LENGTH) {
    return problem(400, `The request is too long (${MAX_REQUEST_LENGTH} characters max).`);
  }
  if (REPLAY && text && !sameText(text, REPLAY_REQUEST)) {
    return problem(
      400,
      "This hosted demo replays a recorded run of the example request, so it can't run a " +
        "different one. Run SignalPulse locally to try your own.",
    );
  }
  if (activeRun) return problem(409, "A campaign is already running. Try again when it ends.");

  activeRun = input.runId;
  const release = () => {
    if (activeRun === input.runId) activeRun = undefined;
  };
  try {
    const options = await campaignStreamOptions({
      threadId: input.threadId,
      runId: input.runId,
      request: text || undefined,
      resume,
      reopen,
      drill: props.drill === true,
      signal: request.signal,
    });
    const events = releaseWhenDone(streamCampaign(options), release);
    return new Response(sseStream(events), {
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        // Don't let a proxy hold events back until the run ends.
        "X-Accel-Buffering": "no",
      },
    });
  } catch (error) {
    release();
    console.error("[campaign] couldn't start:", error);
    return problem(503, `The campaign couldn't start: ${startupProblem(error)}`);
  }
}

/**
 * What to tell the visitor when the run can't start. A failed database query's message is the
 * SQL and its parameters, which is noise to them; the driver's error underneath it ("password
 * authentication failed", "getaddrinfo ENOTFOUND ...") says what's wrong. The full error is in
 * the server log.
 */
function startupProblem(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  if (error.message.startsWith("Failed query:")) {
    const cause = error.cause instanceof Error ? error.cause.message : "unknown error";
    return `the database couldn't be reached (${cause}).`;
  }
  return error.message;
}
