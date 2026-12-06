/**
 * Renders /outbox: the emails the hosted demo "sent". On Vercel there's no Mailpit, so approved
 * emails go to an outbox table in Postgres instead (only sandbox .example addresses). Locally,
 * emails go to Mailpit and this list stays empty.
 */
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";

import { Mail } from "@/components/icons";
import { PageHeader } from "@/components/ui";

import { listSentEmails } from "@/lib/campaign-runtime";
import { REPLAY } from "@/lib/mode";

export const metadata: Metadata = {
  title: "Outbox · SignalPulse",
  description: "Emails the hosted demo sent after the rep approved them.",
};

const when = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "UTC",
});

async function SentEmails() {
  await connection(); // read the database per request, never at build time
  const emails = await listSentEmails();
  if (emails.length === 0) {
    return (
      <p className="rounded-2xl border border-dashed border-line px-6 py-12 text-center text-sm text-foreground/55">
        Nothing sent yet. Run a campaign, approve an email, and it shows up here.
      </p>
    );
  }
  return (
    <ul className="card flex flex-col divide-y divide-line p-1">
      {emails.map((email) => (
        <li key={email.id}>
          <Link
            href={`/outbox/view/${email.id}`}
            className="flex items-start gap-3 rounded-xl px-4 py-3 transition hover:bg-foreground/[0.03]"
          >
            <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-accent/10 text-accent">
              <Mail size={15} />
            </span>
            <span className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                <span className="font-medium">{email.subject}</span>
                <span className="font-mono text-xs text-foreground/50">
                  {when.format(email.sentAt)} UTC
                </span>
              </span>
              <span className="text-xs text-foreground/60">
                {email.fromName} → {email.toName} &lt;{email.toEmail}&gt;
              </span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export default function OutboxPage() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-8 px-4 py-12 sm:px-6">
      <PageHeader eyebrow="Sent emails" title="Outbox">
        <p className="text-base leading-7 text-foreground/65">
          {REPLAY
            ? "Emails approved in the hosted demo. They go to fictional .example contacts, so nothing leaves this app."
            : "Locally, approved emails go to Mailpit (http://localhost:8025). This outbox is used by the hosted demo."}
        </p>
      </PageHeader>
      <Suspense fallback={<p className="text-sm text-foreground/60">Loading the outbox…</p>}>
        <SentEmails />
      </Suspense>
    </main>
  );
}
