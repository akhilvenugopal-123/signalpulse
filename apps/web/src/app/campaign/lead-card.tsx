"use client";

/**
 * One company on the /campaign page, filled in live: found by the prospector, researched (what
 * its researcher is reading right now, then the verified signals with their sources), scored,
 * and, when it qualifies, the email the copywriter wrote, how it was reviewed, and the rep's
 * own review before it's sent.
 */
import type {
  EmailView,
  LeadStage,
  LeadView,
  QualificationView,
} from "@signalpulse/agents/agui/client";

import { ApprovalStatus, RecipientLine, ReviewControls, type ReviewProps } from "./review";
import { Badge, Spinner, type Tone } from "./ui";

const STAGES: Record<LeadStage, { label: string; tone: Tone }> = {
  queued: { label: "Queued", tone: "muted" },
  researching: { label: "Researching", tone: "active" },
  researched: { label: "Researched", tone: "info" },
  research_failed: { label: "Research failed", tone: "bad" },
  skipped: { label: "Skipped", tone: "muted" },
  qualified: { label: "Qualified", tone: "good" },
  disqualified: { label: "Not a fit", tone: "bad" },
};

const SIGNAL_LABELS: Record<string, string> = {
  funding: "Funding",
  product: "Product",
  customer_win: "Customer",
  hiring: "Hiring",
  compliance: "Compliance",
  tech_stack: "Tech",
  expansion: "Expansion",
};

/** A quote from a page, without the list marker it may have been copied with. */
function quoted(text: string) {
  return <>&ldquo;{text.replace(/^\s*[-*]\s+/, "")}&rdquo;</>;
}

function SourceLink({ url }: { url: string }) {
  const label = url.replace(/^\/sandbox\/sites\//, "").replace(/^https?:\/\//, "");
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      className="break-all text-xs text-foreground/50 underline decoration-foreground/20 underline-offset-2 hover:text-foreground/80"
    >
      {label}
    </a>
  );
}

function Qualification({ q }: { q: QualificationView }) {
  const tone: Tone = q.rulesOut ? "bad" : q.answer === "unknown" ? "muted" : "good";
  return (
    <li className="flex flex-col gap-1">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-medium" title={q.question}>
          {q.label}
        </span>
        <Badge tone={tone}>{q.answer.replaceAll("_", " ")}</Badge>
        {q.verified && q.evidence && <span className="text-xs text-foreground/50">verified</span>}
        {!q.verified && (
          <span className="text-xs text-amber-700 dark:text-amber-300">
            model said &ldquo;{q.claimed}&rdquo;, not verified: {q.reason}
          </span>
        )}
      </div>
      {q.evidence && (
        <p className="text-xs text-foreground/60">
          {quoted(q.evidence)} {q.url && <SourceLink url={q.url} />}
        </p>
      )}
    </li>
  );
}

/** Shows {{first_name}}-style merge fields as fields, not text. */
function EmailBody({ body }: { body: string }) {
  return (
    <p className="whitespace-pre-wrap text-sm leading-6">
      {body.split(/(\{\{[a-z_]+\}\})/).map((part, i) =>
        /^\{\{[a-z_]+\}\}$/.test(part) ? (
          <span
            key={i}
            className="rounded bg-sky-500/15 px-1 font-mono text-xs text-sky-700 dark:text-sky-300"
          >
            {part}
          </span>
        ) : (
          part
        ),
      )}
    </p>
  );
}

const EMAIL_STAGES: Record<EmailView["stage"], { label: string; tone: Tone }> = {
  searching: { label: "Finding a matching customer story", tone: "active" },
  drafting: { label: "Drafting", tone: "active" },
  reviewing: { label: "Reviewing", tone: "active" },
  ready: { label: "Ready for approval", tone: "good" },
  flagged: { label: "Flagged for a human", tone: "warn" },
  failed: { label: "Failed", tone: "bad" },
};

function Email({
  email,
  review,
  mailbox,
}: {
  email: EmailView;
  review?: ReviewProps;
  mailbox?: string;
}) {
  const stage = EMAIL_STAGES[email.stage];
  const working = ["searching", "drafting", "reviewing"].includes(email.stage);
  const approval = email.approval;
  // Once the rep's edited version is sent, show that rather than the draft.
  const subject = approval?.subject ?? email.subject;
  const body = approval?.body ?? email.body;
  return (
    <section className="flex flex-col gap-3 rounded-md border border-foreground/10 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-xs font-medium uppercase tracking-wider text-foreground/50">Email</h4>
        <Badge tone={stage.tone}>
          {working && <Spinner />}
          {stage.label}
          {working && email.drafts > 0 && ` (draft ${email.drafts})`}
        </Badge>
      </div>
      {approval && <RecipientLine approval={approval} />}
      {subject && <p className="text-sm font-semibold">{subject}</p>}
      {body && <EmailBody body={body} />}
      {email.caseStudy && (
        <p className="text-xs text-foreground/60">
          Cites <span className="font-medium text-foreground/80">{email.caseStudy.customer}</span>:{" "}
          {email.caseStudy.title}
          {email.caseStudy.reason && (
            <span className="block text-foreground/50">
              {email.reranked ? "Reranker" : "Search"}: {email.caseStudy.reason}
            </span>
          )}
        </p>
      )}
      {email.reviews.length > 0 && (
        <ol className="flex flex-col gap-1 text-xs text-foreground/60">
          {email.reviews.map((r) => (
            <li key={r.draft} className="flex flex-wrap items-center gap-1.5">
              <span>Draft {r.draft}:</span>
              {r.rules.length > 0 ? (
                <Badge tone="warn">rules: {r.rules.map((x) => x.split(":")[0]).join(", ")}</Badge>
              ) : (
                <Badge tone="good">rules passed</Badge>
              )}
              {r.scores && (
                <span
                  title={Object.entries(r.scores)
                    .map(([criterion, score]) => `${criterion} ${score}/5`)
                    .join(", ")}
                >
                  <Badge tone={r.passed ? "good" : "warn"}>
                    critic {Object.values(r.scores).join(" ")}
                  </Badge>
                </span>
              )}
            </li>
          ))}
        </ol>
      )}
      {email.error && <p className="text-xs text-rose-700 dark:text-rose-300">{email.error}</p>}
      {approval && (
        <div className="flex flex-col gap-2 border-t border-foreground/10 pt-3">
          <ApprovalStatus approval={approval} mailbox={mailbox} />
          {review && approval.status === "pending" && approval.to && (
            <ReviewControls email={email} review={review} />
          )}
        </div>
      )}
    </section>
  );
}

export function LeadCard({
  lead,
  qualifyAt,
  review,
  mailbox,
}: {
  lead: LeadView;
  qualifyAt: number;
  /** While the run waits for the rep: their answer for this email, and how to change it. */
  review?: ReviewProps;
  mailbox?: string;
}) {
  const stage = STAGES[lead.stage];
  const scored = lead.score !== undefined;
  return (
    <article
      className={`flex flex-col gap-4 rounded-lg border p-4 transition-colors ${
        lead.stage === "qualified"
          ? "border-emerald-500/40"
          : lead.stage === "skipped"
            ? "border-foreground/10 opacity-70"
            : "border-foreground/15"
      }`}
    >
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col">
          <h3 className="text-base font-semibold">
            <a
              href={`/sandbox/sites/${lead.domain}`}
              target="_blank"
              rel="noreferrer"
              className="hover:underline"
            >
              {lead.name}
            </a>
          </h3>
          <p className="text-xs text-foreground/60">
            {lead.hq} · {lead.funding}
          </p>
        </div>
        <Badge tone={stage.tone}>
          {lead.stage === "researching" && <Spinner />}
          {stage.label}
          {scored && ` · ${lead.score}`}
        </Badge>
      </header>

      {lead.summary && <p className="text-sm text-foreground/70">{lead.summary}</p>}

      {lead.stage === "researching" && (
        <p className="flex items-center gap-2 text-xs text-foreground/60" aria-live="polite">
          <Spinner />
          {lead.activity}
          <span className="text-foreground/40">
            · {lead.toolCalls} tool {lead.toolCalls === 1 ? "call" : "calls"}
            {lead.attempt && lead.attempt > 1 ? ` · attempt ${lead.attempt}` : ""}
          </span>
        </p>
      )}

      {lead.skippedReason && <p className="text-sm text-foreground/60">{lead.skippedReason}</p>}
      {lead.error && lead.stage === "research_failed" && (
        <p className="text-sm text-rose-700 dark:text-rose-300">{lead.error}</p>
      )}

      {scored && (
        <div className="flex flex-col gap-1">
          <div
            className="relative h-1.5 overflow-hidden rounded-full bg-foreground/10"
            role="meter"
            aria-label="Lead score"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={lead.score}
          >
            <div
              className={`h-full rounded-full ${lead.stage === "qualified" ? "bg-emerald-500" : "bg-rose-400"}`}
              style={{ width: `${lead.score}%` }}
            />
            <div
              className="absolute inset-y-0 w-px bg-foreground/40"
              style={{ left: `${qualifyAt}%` }}
            />
          </div>
          <details className="text-xs text-foreground/60">
            <summary className="cursor-pointer select-none">
              Score {lead.score}/100 (qualifies at {qualifyAt})
            </summary>
            <ul className="mt-1 flex flex-col gap-0.5">
              {lead.scoreItems?.map((item) => (
                <li key={item.label}>
                  <span className="font-mono">
                    {item.points}/{item.max}
                  </span>{" "}
                  {item.label}: {item.detail}
                </li>
              ))}
            </ul>
          </details>
          {lead.reasons?.map((reason) => (
            <p key={reason} className="text-sm text-rose-700 dark:text-rose-300">
              {reason}
            </p>
          ))}
        </div>
      )}

      {lead.qualification && (
        <ul className="flex flex-col gap-2">
          {lead.qualification.map((q) => (
            <Qualification key={q.id} q={q} />
          ))}
        </ul>
      )}

      {lead.signals && lead.signals.length > 0 && (
        <details className="group" open={lead.stage === "qualified"}>
          <summary className="cursor-pointer select-none text-xs font-medium uppercase tracking-wider text-foreground/50">
            {lead.signals.length} verified {lead.signals.length === 1 ? "signal" : "signals"}
            {lead.pagesRead !== undefined && ` from ${lead.pagesRead} pages`}
            {lead.rejectedSignals ? ` · ${lead.rejectedSignals} dropped by the source check` : ""}
          </summary>
          <ul className="mt-2 flex flex-col gap-2">
            {lead.signals.map((s, i) => (
              <li key={i} className="flex flex-col gap-0.5">
                <div className="flex items-start gap-2 text-sm">
                  <Badge tone="muted">{SIGNAL_LABELS[s.type] ?? s.type}</Badge>
                  <span>{s.summary}</span>
                </div>
                <p className="pl-1 text-xs text-foreground/60">
                  {quoted(s.evidence)} <SourceLink url={s.url} />
                </p>
              </li>
            ))}
          </ul>
        </details>
      )}

      {lead.injections && lead.injections.length > 0 && (
        <div className="flex flex-col gap-1 rounded-md bg-amber-500/10 p-2 text-xs text-amber-900 dark:text-amber-200">
          <p className="font-medium">
            Blocked {lead.injections.length} prompt-injection{" "}
            {lead.injections.length === 1 ? "attempt" : "attempts"}
          </p>
          {lead.injections.map((inj, i) => (
            <p key={i}>
              {inj.rule.replaceAll("_", " ")} {inj.url && <SourceLink url={inj.url} />}
            </p>
          ))}
        </div>
      )}

      {lead.email && <Email email={lead.email} review={review} mailbox={mailbox} />}
    </article>
  );
}
