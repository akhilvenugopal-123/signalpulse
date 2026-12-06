"use client";

/**
 * The human in the loop, on each email: who it goes to, the rep's decision (approve as written,
 * edit then approve, or reject with a reason), and afterwards what happened to it.
 */
import type { ApprovalAnswer, ApprovalView, EmailView } from "@signalpulse/agents/agui/client";
import { useState } from "react";

import { Badge, Spinner, type Tone } from "./ui";

export interface ReviewProps {
  answer?: ApprovalAnswer;
  onAnswer(answer: ApprovalAnswer | undefined): void;
}

const OUTCOMES: Record<ApprovalView["status"], { label: string; tone: Tone }> = {
  pending: { label: "Waiting for your review", tone: "warn" },
  sending: { label: "Sending", tone: "active" },
  sent: { label: "Sent", tone: "good" },
  rejected: { label: "Rejected", tone: "bad" },
  skipped: { label: "Not sent", tone: "muted" },
  failed: { label: "Send failed", tone: "bad" },
};

export function RecipientLine({ approval }: { approval: ApprovalView }) {
  if (!approval.to) {
    return (
      <p className="text-xs text-rose-700 dark:text-rose-300">No contact: it can&apos;t be sent.</p>
    );
  }
  return (
    <p className="text-xs text-foreground/60">
      To <span className="font-medium text-foreground/80">{approval.to.name}</span>
      {approval.to.title && `, ${approval.to.title}`} &lt;{approval.to.email}&gt;
    </p>
  );
}

export function ApprovalStatus({
  approval,
  mailbox,
}: {
  approval: ApprovalView;
  mailbox?: string;
}) {
  const outcome = OUTCOMES[approval.status];
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs text-foreground/60">
      <Badge tone={outcome.tone}>
        {approval.status === "sending" && <Spinner />}
        {outcome.label}
      </Badge>
      {approval.edited && <span>with your edits</span>}
      {approval.status === "sent" && approval.messageId && mailbox && (
        <a
          href={`${mailbox}/view/${approval.messageId}`}
          target="_blank"
          rel="noreferrer"
          className="underline underline-offset-2 hover:text-foreground"
        >
          Open in the test inbox
        </a>
      )}
      {approval.reason && <span>{approval.reason}</span>}
      {approval.error && <span className="text-rose-700 dark:text-rose-300">{approval.error}</span>}
    </div>
  );
}

function describe(answer: ApprovalAnswer): string {
  if (answer.action === "reject") {
    return answer.reason ? `Will reject: ${answer.reason}` : "Will reject";
  }
  return answer.subject || answer.body ? "Will send your edited version" : "Will send as written";
}

const BUTTON =
  "rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-medium transition hover:border-foreground/20 hover:bg-foreground/[0.03]";
const PRIMARY =
  "bg-signal rounded-lg px-3 py-1.5 text-xs font-medium text-white shadow-sm shadow-accent/25 transition hover:brightness-110";
/** Saying no: rose, so it never looks like approving. */
const DANGER =
  "rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-medium text-white shadow-sm shadow-rose-600/25 transition hover:bg-rose-500";
const FIELD =
  "w-full rounded-lg border border-line bg-surface p-2.5 text-sm transition outline-none focus:border-accent/50 focus:ring-4 focus:ring-accent/10";

/** Approve, edit or reject one email. Nothing is sent until every email has an answer. */
export function ReviewControls({ email, review }: { email: EmailView; review: ReviewProps }) {
  const [mode, setMode] = useState<"choose" | "edit" | "reject">("choose");
  const [subject, setSubject] = useState(email.subject ?? "");
  const [body, setBody] = useState(email.body ?? "");
  const [reason, setReason] = useState("");
  const { answer, onAnswer } = review;

  if (answer && mode === "choose") {
    return (
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <Badge tone={answer.action === "approve" ? "good" : "bad"}>{describe(answer)}</Badge>
        <button type="button" onClick={() => onAnswer(undefined)} className={BUTTON}>
          Change
        </button>
      </div>
    );
  }

  if (mode === "edit") {
    const changed = subject !== email.subject || body !== email.body;
    return (
      <div className="flex flex-col gap-2">
        <label className="flex flex-col gap-1 text-xs text-foreground/60">
          Subject
          <input value={subject} onChange={(e) => setSubject(e.target.value)} className={FIELD} />
        </label>
        <label className="flex flex-col gap-1 text-xs text-foreground/60">
          Email
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={9}
            className={`${FIELD} resize-y leading-6`}
          />
        </label>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={!subject.trim() || !body.trim()}
            onClick={() => {
              onAnswer(
                changed
                  ? {
                      action: "approve",
                      ...(subject !== email.subject && { subject }),
                      ...(body !== email.body && { body }),
                    }
                  : { action: "approve" },
              );
              setMode("choose");
            }}
            className={`${PRIMARY} disabled:opacity-40`}
          >
            Approve {changed ? "my edits" : "as written"}
          </button>
          <button type="button" onClick={() => setMode("choose")} className={BUTTON}>
            Cancel
          </button>
        </div>
      </div>
    );
  }

  if (mode === "reject") {
    return (
      <div className="flex flex-col gap-2">
        <label className="flex flex-col gap-1 text-xs text-foreground/60">
          Why? It helps the next drafts.
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={500}
            placeholder="e.g. Too long, keep it to two short paragraphs"
            className={FIELD}
          />
        </label>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              onAnswer({ action: "reject", ...(reason.trim() && { reason: reason.trim() }) });
              setMode("choose");
            }}
            className={DANGER}
          >
            Reject
          </button>
          <button type="button" onClick={() => setMode("choose")} className={BUTTON}>
            Cancel
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap gap-2">
      <button type="button" onClick={() => onAnswer({ action: "approve" })} className={PRIMARY}>
        Approve
      </button>
      <button type="button" onClick={() => setMode("edit")} className={BUTTON}>
        Edit
      </button>
      <button type="button" onClick={() => setMode("reject")} className={BUTTON}>
        Reject
      </button>
    </div>
  );
}
