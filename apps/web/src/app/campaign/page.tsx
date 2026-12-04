/**
 * Renders /campaign: the rep types a request, the agents run it, and the page shows the run
 * live over AG-UI (lead cards on the left, the agents' activity on the right).
 */
import { DEMO_ICP, DEMO_SELLER } from "@signalpulse/sandbox";
import type { Metadata } from "next";
import Link from "next/link";

import { CampaignRunner } from "./campaign-runner";

export const metadata: Metadata = {
  title: "Run a campaign · SignalPulse",
  description: "Watch research, scoring and outreach agents work a request live, over AG-UI.",
};

export default function CampaignPage() {
  return (
    <main className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-8 px-4 py-10 sm:px-6">
      <header className="flex flex-col gap-3">
        <p className="font-mono text-xs uppercase tracking-widest text-foreground/60">
          <Link href="/" className="hover:text-foreground">
            SignalPulse
          </Link>{" "}
          / Campaign
        </p>
        <h1 className="text-3xl font-semibold tracking-tight">Run a campaign</h1>
        <p className="max-w-3xl text-base leading-7 text-foreground/70">
          You sell for {DEMO_SELLER.name}: {DEMO_SELLER.product.charAt(0).toLowerCase()}
          {DEMO_SELLER.product.slice(1)}. Describe who to find: agents search the{" "}
          <Link href="/sandbox" className="underline underline-offset-2">
            sandbox internet
          </Link>
          , research each company in parallel, check every claim against its source, score the leads
          and draft an email for each one that fits. Nothing is sent: emails wait for your approval.
        </p>
      </header>
      <CampaignRunner defaultRequest={DEMO_ICP.query} />
    </main>
  );
}
