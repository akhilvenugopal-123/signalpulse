/**
 * The browser side of a campaign run (import "@signalpulse/agents/agui/client"): reads the SSE
 * stream and folds AG-UI events into what the page renders. No server imports.
 */
import { EventType, type Event as AguiEvent } from "@ag-ui/core";

import { applyPatch } from "./patch";
import { describeToolCall, type CampaignView } from "./view";

export * from "./view";
export { applyPatch, pointer } from "./patch";
export { readSse } from "./sse";

/** One line in the activity feed. */
export interface FeedItem {
  id: string;
  kind: "message" | "step" | "agent" | "tool";
  text: string;
  status: "running" | "done" | "failed";
  /** The subagent run it belongs to. */
  agent?: string;
  /** A tool's result, or why something failed. */
  detail?: string;
  /** A tool call's name and its arguments as they stream in (JSON text). */
  tool?: { name: string; args: string };
  at: number;
}

export interface RunState {
  status: "idle" | "running" | "done" | "failed" | "cancelled";
  threadId?: string;
  runId?: string;
  view?: CampaignView;
  /** What happened, in order: the supervisor's messages, steps, subagents and tool calls. */
  feed: FeedItem[];
  error?: string;
  /** Events received, for the status line. */
  events: number;
}

export const IDLE_RUN: RunState = { status: "idle", feed: [], events: 0 };

const STEP_LABELS: Record<string, string> = {
  icp_parser: "Parse the request into an ICP",
  prospector: "Find matching companies",
  scorer: "Score the researched leads",
};

function update(feed: FeedItem[], id: string, change: (item: FeedItem) => FeedItem): FeedItem[] {
  return feed.map((item) => (item.id === id ? change(item) : item));
}

function parseArgs(json: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(json);
    return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** Applies one AG-UI event. Events this page doesn't use are counted and otherwise ignored. */
export function reduceRun(state: RunState, event: AguiEvent): RunState {
  const at = event.timestamp ?? Date.now();
  const next = { ...state, events: state.events + 1 };
  const push = (item: Omit<FeedItem, "at">) => ({ ...next, feed: [...next.feed, { ...item, at }] });
  const sub = "subagentRunId" in event && event.subagentRunId ? { agent: event.subagentRunId } : {};

  switch (event.type) {
    case EventType.RUN_STARTED:
      return {
        status: "running",
        threadId: event.threadId,
        runId: event.runId,
        feed: [],
        events: 1,
      };
    case EventType.STATE_SNAPSHOT:
      return { ...next, view: event.snapshot as CampaignView };
    case EventType.STATE_DELTA:
      return next.view ? { ...next, view: applyPatch(next.view, event.delta) } : next;

    case EventType.TEXT_MESSAGE_START:
      return push({ id: event.messageId, kind: "message", text: "", status: "running" });
    case EventType.TEXT_MESSAGE_CONTENT:
      return {
        ...next,
        feed: update(next.feed, event.messageId, (m) => ({ ...m, text: m.text + event.delta })),
      };
    case EventType.TEXT_MESSAGE_END:
      return {
        ...next,
        feed: update(next.feed, event.messageId, (m) => ({ ...m, status: "done" })),
      };

    case EventType.STEP_STARTED:
      return push({
        id: `step:${event.stepName}`,
        kind: "step",
        text: STEP_LABELS[event.stepName] ?? event.stepName,
        status: "running",
      });
    case EventType.STEP_FINISHED:
      return {
        ...next,
        feed: update(next.feed, `step:${event.stepName}`, (s) => ({ ...s, status: "done" })),
      };

    case EventType.SUBAGENT_STARTED:
      return push({
        id: event.subagentRunId,
        kind: "agent",
        text: event.description ?? event.name,
        status: "running",
        agent: event.subagentRunId,
      });
    case EventType.SUBAGENT_FINISHED:
      return {
        ...next,
        feed: update(next.feed, event.subagentRunId, (a) => ({ ...a, status: "done" })),
      };
    case EventType.SUBAGENT_ERROR:
      return {
        ...next,
        feed: update(next.feed, event.subagentRunId, (a) => ({
          ...a,
          status: "failed",
          detail: event.message,
        })),
      };

    case EventType.TOOL_CALL_START:
      return push({
        id: event.toolCallId,
        kind: "tool",
        text: event.toolCallName,
        status: "running",
        tool: { name: event.toolCallName, args: "" },
        ...sub,
      });
    case EventType.TOOL_CALL_ARGS:
      return {
        ...next,
        feed: update(next.feed, event.toolCallId, (t) => ({
          ...t,
          tool: { name: t.tool?.name ?? t.text, args: (t.tool?.args ?? "") + event.delta },
        })),
      };
    case EventType.TOOL_CALL_END:
      return {
        ...next,
        feed: update(next.feed, event.toolCallId, (t) => ({
          ...t,
          text: describeToolCall(t.tool?.name ?? t.text, parseArgs(t.tool?.args ?? "")),
        })),
      };
    case EventType.TOOL_CALL_RESULT: {
      const content = typeof event.content === "string" ? event.content : "";
      return {
        ...next,
        feed: update(next.feed, event.toolCallId, (t) => ({
          ...t,
          status: content.startsWith("Failed:") ? "failed" : "done",
          detail: content,
        })),
      };
    }

    case EventType.RUN_FINISHED:
      return { ...next, status: event.outcome?.type === "cancelled" ? "cancelled" : "done" };
    case EventType.RUN_ERROR:
      return { ...next, status: "failed", error: event.message };
    default:
      return next;
  }
}
