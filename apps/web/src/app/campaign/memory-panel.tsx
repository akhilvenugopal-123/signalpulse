"use client";

/**
 * Long-term memory, visible and editable: the preferences learned from the rep's past edits and
 * rejections. Every campaign's copywriter follows them; forgetting one takes it out of the next
 * campaign's prompt.
 */
import type { MemoryItem } from "@signalpulse/agents/agui/client";
import { useEffect, useState } from "react";

import { Lightbulb } from "@/components/icons";

import { Badge } from "./ui";

export function MemoryPanel({
  refreshKey,
  learned,
}: {
  /** Changes when the list may have changed (a review finished). */
  refreshKey: string;
  /** What the last review taught, to mark as new. */
  learned?: MemoryItem[];
}) {
  const [items, setItems] = useState<MemoryItem[] | null>(null);
  const [error, setError] = useState<string>();

  useEffect(() => {
    let current = true;
    fetch("/api/memory")
      .then(async (response) => {
        const body = (await response.json()) as { preferences?: MemoryItem[]; error?: string };
        if (!current) return;
        if (body.preferences) {
          setItems(body.preferences);
          setError(undefined);
        } else {
          setError(body.error ?? `The server answered ${response.status}.`);
        }
      })
      .catch((e: unknown) => current && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      current = false;
    };
  }, [refreshKey]);

  async function forget(id: string) {
    const response = await fetch(`/api/memory?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    if (response.ok || response.status === 404) {
      setItems((list) => list?.filter((item) => item.id !== id) ?? null);
    }
  }

  const fresh = new Set(learned?.map((l) => l.id));
  return (
    <section aria-labelledby="memory-heading" className="card flex flex-col gap-2.5 p-4">
      <h2 id="memory-heading" className="flex items-center gap-2 text-sm font-semibold">
        <Lightbulb size={15} className="text-accent" />
        Memory
      </h2>
      <p className="text-xs leading-5 text-foreground/55">
        Preferences learned from your edits and rejections. Every new draft follows them.
      </p>
      {error ? (
        <p className="text-xs wrap-anywhere text-rose-700 dark:text-rose-300">{error}</p>
      ) : items === null ? (
        <p className="text-xs text-foreground/50">Loading...</p>
      ) : items.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line p-3 text-xs leading-5 text-foreground/50">
          Nothing yet. Edit or reject an email during review, and what it teaches shows up here.
        </p>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {items.map((item) => (
            <li
              key={item.id}
              className="flex items-start gap-2 rounded-lg bg-foreground/[0.04] px-3 py-2 text-[13px] leading-5"
            >
              <span className="flex-1">
                {fresh.has(item.id) && (
                  <span className="mr-1.5">
                    <Badge tone="good">new</Badge>
                  </span>
                )}
                {item.content}
              </span>
              <button
                type="button"
                onClick={() => forget(item.id)}
                className="shrink-0 text-xs text-foreground/50 underline underline-offset-2 hover:text-foreground"
              >
                Forget
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
