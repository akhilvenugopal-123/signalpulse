/**
 * Small pieces shared by the /campaign page: status badges, the spinner, the status dot, the
 * score ring, and the colour each tone uses (light and dark).
 */
import type { ReactNode } from "react";

export type Tone = "muted" | "active" | "info" | "good" | "warn" | "bad";

const TONES: Record<Tone, string> = {
  muted: "bg-foreground/5 text-foreground/65 ring-foreground/10",
  active: "bg-sky-500/10 text-sky-700 ring-sky-500/25 dark:text-sky-300",
  info: "bg-accent/10 text-accent ring-accent/25",
  good: "bg-emerald-500/10 text-emerald-700 ring-emerald-500/25 dark:text-emerald-300",
  warn: "bg-amber-500/10 text-amber-800 ring-amber-500/30 dark:text-amber-300",
  bad: "bg-rose-500/10 text-rose-700 ring-rose-500/20 dark:text-rose-300",
};

export function Badge({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${TONES[tone]}`}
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

/** A lead's score out of 100 as a ring, green when it qualifies. */
export function ScoreRing({ score, qualified }: { score: number; qualified: boolean }) {
  const radius = 16;
  const circumference = 2 * Math.PI * radius;
  return (
    <span
      className="relative inline-flex size-11 shrink-0 items-center justify-center"
      role="meter"
      aria-label="Lead score"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={score}
    >
      <svg viewBox="0 0 40 40" className="absolute inset-0 -rotate-90" aria-hidden="true">
        <circle cx="20" cy="20" r={radius} fill="none" strokeWidth="3.5" className="stroke-line" />
        <circle
          cx="20"
          cy="20"
          r={radius}
          fill="none"
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - score / 100)}
          className={qualified ? "stroke-emerald-500" : "stroke-rose-400"}
        />
      </svg>
      <span className="text-xs font-semibold tabular-nums">{score}</span>
    </span>
  );
}

/** "researcher:supportbay.example:2" -> "supportbay.example". */
export function agentDomain(agent: string | undefined): string | undefined {
  return agent?.split(":")[1];
}
