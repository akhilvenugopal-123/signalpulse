/**
 * Renders /outbox: the emails the hosted demo "sent". On Vercel there's no Mailpit, so approved
 * emails go to an outbox table in Postgres instead (only sandbox .example addresses). Locally,
 * emails go to Mailpit and this list stays empty.
 */
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";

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
      <p className="text-sm text-foreground/60">
        Nothing sent yet. Run a campaign, approve an email, and it shows up here.
      </p>
    );
  }
  return (
    <ul className="flex flex-col divide-y divide-foreground/10 rounded-lg border border-foreground/10">
      {emails.map((email) => (
        <li key={email.id}>
          <Link
            href={`/outbox/view/${email.id}`}
            className="flex flex-col gap-1 px-4 py-3 hover:bg-foreground/[0.03]"
          >
            <span className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
              <span className="font-medium">{email.subject}</span>
              <span className="font-mono text-xs text-foreground/50">
                {when.format(email.sentAt)} UTC
              </span>
            </span>
            <span className="text-xs text-foreground/60">
              {email.fromName} → {email.toName} &lt;{email.toEmail}&gt;
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export default function OutboxPage() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-8 px-4 py-10 sm:px-6">
      <header className="flex flex-col gap-3">
        <p className="font-mono text-xs uppercase tracking-widest text-foreground/60">
          <Link href="/" className="hover:text-foreground">
            SignalPulse
          </Link>{" "}
          / Outbox
        </p>
        <h1 className="text-3xl font-semibold tracking-tight">Outbox</h1>
        <p className="text-base leading-7 text-foreground/70">
          {REPLAY
            ? "Emails approved in the hosted demo. They go to fictional .example contacts, so nothing leaves this app."
            : "Locally, approved emails go to Mailpit (http://localhost:8025). This outbox is used by the hosted demo."}
        </p>
      </header>
      <Suspense fallback={<p className="text-sm text-foreground/60">Loading the outbox…</p>}>
        <SentEmails />
      </Suspense>
    </main>
  );
}
