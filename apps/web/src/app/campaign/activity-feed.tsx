"use client";

/**
 * The run as it happens, in order: the supervisor's messages, its own steps, each subagent
 * (a researcher per company, a copywriter per qualified lead) and every tool call they make.
 * Each line is one or more AG-UI events; the feed keeps itself scrolled to the newest line
 * unless the reader has scrolled up.
 */
import type { FeedItem, LeadView } from "@signalpulse/agents/agui/client";
import { useEffect, useRef } from "react";

import { agentDomain, StatusDot } from "./ui";

function AgentTag({ agent, leads }: { agent?: string; leads: Record<string, LeadView> }) {
  const domain = agentDomain(agent);
  if (!agent || !domain) return null;
  const role = agent.startsWith("copywriter") ? "copywriter" : "researcher";
  return (
    <span className="shrink-0 rounded-md bg-foreground/[0.06] px-1.5 py-px font-sans text-[10px] text-foreground/65">
      {leads[domain]?.name ?? domain} · {role}
    </span>
  );
}

function Line({ item, leads }: { item: FeedItem; leads: Record<string, LeadView> }) {
  switch (item.kind) {
    case "message":
      return (
        <li className="rounded-xl rounded-tl-sm bg-accent/[0.07] px-3 py-2 text-[13px] leading-6 text-foreground/85">
          {item.text}
        </li>
      );
    case "step":
      return (
        <li className="flex items-center gap-2 pt-1.5 text-xs font-semibold text-foreground/80">
          <StatusDot status={item.status} />
          {item.text}
        </li>
      );
    case "agent":
      return (
        <li className="flex flex-wrap items-center gap-2 pt-1.5 text-xs font-semibold text-foreground/80">
          <StatusDot status={item.status} />
          {item.text}
          {item.detail && (
            <span className="font-normal text-rose-700 dark:text-rose-300">{item.detail}</span>
          )}
        </li>
      );
    case "tool":
      return (
        <li className="ml-1 flex items-start gap-2 border-l border-line pl-3 font-mono text-[11px] leading-5 text-foreground/65">
          <span className="mt-1.5">
            <StatusDot status={item.status} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-center gap-1.5">
              <span className="text-foreground/90">{item.tool?.name}</span>
              <AgentTag agent={item.agent} leads={leads} />
            </span>
            <span className="block font-sans break-words">
              {item.text}
              {item.detail && <span className="text-foreground/45"> · {item.detail}</span>}
            </span>
          </span>
        </li>
      );
  }
}

export function ActivityFeed({
  feed,
  leads,
}: {
  feed: FeedItem[];
  leads: Record<string, LeadView>;
}) {
  const list = useRef<HTMLOListElement>(null);
  const following = useRef(true);

  useEffect(() => {
    const el = list.current;
    if (el && following.current) el.scrollTop = el.scrollHeight;
  }, [feed]);

  return (
    <ol
      ref={list}
      onScroll={(e) => {
        const el = e.currentTarget;
        following.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
      }}
      className="flex max-h-[60vh] flex-col gap-1.5 overflow-y-auto pr-1 lg:max-h-[calc(100vh-24rem)] lg:min-h-48"
      aria-label="Agent activity"
    >
      {feed.length === 0 ? (
        <li className="rounded-xl border border-dashed border-line p-4 text-center text-sm text-foreground/50">
          The agents&apos; work shows up here as it happens.
        </li>
      ) : (
        feed.map((item) => <Line key={item.id} item={item} leads={leads} />)
      )}
    </ol>
  );
}
