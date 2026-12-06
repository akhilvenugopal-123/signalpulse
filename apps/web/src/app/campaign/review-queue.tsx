"use client";

/**
 * The approval queue: campaigns paused for the rep's review. A paused run lives in the
 * checkpointer for as long as it takes, so the rep can close the tab and come back; "Open"
 * shows its board again and asks for the same decisions.
 */
import { useEffect, useState } from "react";

import { Inbox } from "@/components/icons";

interface PendingReview {
  threadId: string;
  name: string;
  createdAt: string;
  drafts: number;
}

export function ReviewQueue({
  refreshKey,
  openThread,
  onOpen,
  disabled,
}: {
  /** Changes when the queue may have changed. */
  refreshKey: string;
  /** The campaign on screen now. */
  openThread?: string;
  onOpen(threadId: string): void;
  disabled: boolean;
}) {
  const [items, setItems] = useState<PendingReview[]>([]);

  useEffect(() => {
    let current = true;
    fetch("/api/campaigns/pending")
      .then((response) => response.json() as Promise<{ campaigns?: PendingReview[] }>)
      .then((body) => current && setItems(body.campaigns ?? []))
      .catch(() => current && setItems([]));
    return () => {
      current = false;
    };
  }, [refreshKey]);

  if (items.length === 0) return null;
  return (
    <section
      aria-labelledby="queue-heading"
      className="card flex flex-col gap-2.5 border-amber-500/40 p-4"
    >
      <h2 id="queue-heading" className="flex items-center gap-2 text-sm font-semibold">
        <Inbox size={15} className="text-amber-500" />
        Waiting for your review
      </h2>
      <ul className="flex flex-col gap-1.5">
        {items.map((item) => (
          <li
            key={item.threadId}
            className="flex items-center gap-2 rounded-lg bg-amber-500/[0.06] px-3 py-2 text-sm"
          >
            <span className="min-w-0 flex-1">
              <span className="block truncate">{item.name}</span>
              <span className="text-xs text-foreground/50">
                {item.drafts} {item.drafts === 1 ? "email" : "emails"} ·{" "}
                {new Date(item.createdAt).toLocaleString()}
              </span>
            </span>
            {item.threadId === openThread ? (
              <span className="text-xs text-foreground/50">open</span>
            ) : (
              <button
                type="button"
                disabled={disabled}
                onClick={() => onOpen(item.threadId)}
                className="shrink-0 rounded-lg border border-line bg-surface px-3 py-1 text-xs font-medium transition hover:border-foreground/20 disabled:opacity-40"
              >
                Open
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
