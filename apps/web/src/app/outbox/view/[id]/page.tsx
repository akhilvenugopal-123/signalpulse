/**
 * Renders /outbox/view/<message id>: one email from the hosted demo's outbox, as it was sent
 * (merge fields filled). The lead card's "Open in the test inbox" link points here in replay
 * mode, the same path shape as Mailpit's /view/<id> locally.
 */
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";

import { findSentEmail } from "@/lib/campaign-runtime";

export const metadata: Metadata = {
  title: "Sent email · SignalPulse",
  description: "An email the hosted demo sent after the rep approved it.",
};

const when = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "UTC",
});

async function SentEmail({ params }: { params: Promise<{ id: string }> }) {
  await connection(); // read the database per request, never at build time
  const { id } = await params;
  const email = await findSentEmail(id);
  if (!email) notFound();
  const lead = email.headers?.["X-SignalPulse-Lead"];
  return (
    <article className="flex flex-col gap-4 rounded-lg border border-foreground/10 p-5">
      <h1 className="text-xl font-semibold tracking-tight">{email.subject}</h1>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-foreground/50">From</dt>
        <dd>
          {email.fromName} &lt;{email.fromEmail}&gt;
        </dd>
        <dt className="text-foreground/50">To</dt>
        <dd>
          {email.toName} &lt;{email.toEmail}&gt;
        </dd>
        <dt className="text-foreground/50">Sent</dt>
        <dd>{when.format(email.sentAt)} UTC</dd>
        {lead && (
          <>
            <dt className="text-foreground/50">Lead</dt>
            <dd className="font-mono text-xs leading-5">{lead}</dd>
          </>
        )}
      </dl>
      <pre className="whitespace-pre-wrap border-t border-foreground/10 pt-4 font-sans text-sm leading-6">
        {email.text}
      </pre>
    </article>
  );
}

export default function SentEmailPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-4 py-10 sm:px-6">
      <p className="font-mono text-xs uppercase tracking-widest text-foreground/60">
        <Link href="/" className="hover:text-foreground">
          SignalPulse
        </Link>{" "}
        /{" "}
        <Link href="/outbox" className="hover:text-foreground">
          Outbox
        </Link>
      </p>
      <Suspense fallback={<p className="text-sm text-foreground/60">Loading the email…</p>}>
        <SentEmail params={params} />
      </Suspense>
    </main>
  );
}
