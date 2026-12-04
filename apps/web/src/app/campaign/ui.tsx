/**
 * Small pieces shared by the /campaign page: status badges, the spinner, and the colour each
 * tone uses (light and dark).
 */
import type { ReactNode } from "react";

export type Tone = "muted" | "active" | "info" | "good" | "warn" | "bad";

const TONES: Record<Tone, string> = {
  muted: "bg-foreground/5 text-foreground/60",
  active: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  info: "bg-violet-500/15 text-violet-700 dark:text-violet-300",
  good: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  warn: "bg-amber-500/15 text-amber-800 dark:text-amber-300",
  bad: "bg-rose-500/15 text-rose-700 dark:text-rose-300",
};

export function Badge({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${TONES[tone]}`}
    >
      {children}
    </span>
  );
}

export function Spinner({ label }: { label?: string }) {
  return (
    <span
      role={label ? "status" : undefined}
      aria-label={label}
      className="inline-block size-3 shrink-0 animate-spin rounded-full border-2 border-current border-t-transparent"
    />
  );
}

export function StatusDot({ status }: { status: "running" | "done" | "failed" }) {
  if (status === "running") return <Spinner />;
  return (
    <span
      aria-hidden="true"
      className={`inline-block size-2 shrink-0 rounded-full ${status === "done" ? "bg-emerald-500" : "bg-rose-500"}`}
    />
  );
}

/** "researcher:supportbay.example:2" -> "supportbay.example". */
export function agentDomain(agent: string | undefined): string | undefined {
  return agent?.split(":")[1];
}
