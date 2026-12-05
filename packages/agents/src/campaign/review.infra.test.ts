/**
 * The review flow against the real services: LangGraph's Postgres checkpointer, Mailpit and the
 * database. The model is scripted, so it costs no quota. Opt in with LIVE_INFRA=1 (needs
 * `pnpm db:up` and migrations); CI skips it.
 *
 *   LIVE_INFRA=1 pnpm --filter @signalpulse/agents exec vitest run src/campaign/review.infra.test.ts
 */
import {
  and,
  campaigns,
  companies,
  createDb,
  emailDrafts,
  eq,
  leads,
  memories,
  type Database,
} from "@signalpulse/db";
import { loadRootEnv } from "@signalpulse/llm/env";
import { createFakeEmbedder, createFakeProvider } from "@signalpulse/llm/testing";
import {
  caseStudies,
  DEMO_ICP,
  DEMO_SELLER,
  findContact,
  SANDBOX_AS_OF,
} from "@signalpulse/sandbox";
import { afterAll, describe, expect, it } from "vitest";

import { createPgPreferenceStore } from "../memory/pg-store";
import { createMailpitMailer, sandboxOnly } from "../outreach/mailer";
import { createCaseStudyRetriever } from "../rag/retriever";
import { createMemoryStore } from "../rag/store";
import { connectResearchTools } from "../research/mcp-tools";
import { ACME_TRUST } from "../seller";
import { createPostgresCheckpointer } from "./checkpointer";
import { complianceAgent } from "./compliance";
import { recordReview, saveCampaign } from "./persist";
import { loadCampaign, resumeCampaign, runCampaign, type CampaignOptions } from "./pipeline";
import { scriptedModel } from "./scripted";

loadRootEnv();
const MAILPIT = process.env.MAILPIT_URL?.trim() || "http://localhost:8025";
/** A seller of its own, so the test never touches Acme Trust's real memory. */
const SELLER = { ...ACME_TRUST, id: "infra-test" };

describe.skipIf(!process.env.LIVE_INFRA)("review flow on the real services", () => {
  const pools: Database[] = [];
  const cleanup: (() => Promise<unknown>)[] = [];
  afterAll(async () => {
    for (const step of cleanup.reverse()) await step().catch(() => {});
    for (const db of pools) await db.$client.end();
  });

  /** One "server": its own pool and checkpointer, like a fresh process after a restart. */
  async function server(): Promise<{ db: Database; options: CampaignOptions }> {
    const db = createDb();
    pools.push(db);
    const tools = await connectResearchTools();
    cleanup.push(() => tools.close());
    const model = scriptedModel("none", ["Keep the email to two short paragraphs."]);
    const embedder = createFakeEmbedder();
    return {
      db,
      options: {
        provider: createFakeProvider(Array.from({ length: 50 }, () => model)),
        tools,
        compliance: complianceAgent(),
        seller: SELLER,
        asOf: SANDBOX_AS_OF,
        concurrency: 4,
        outreach: {
          retriever: createCaseStudyRetriever({
            store: await createMemoryStore(caseStudies, embedder),
            embedder,
          }),
        },
        review: {
          contactFor: findContact,
          sender: DEMO_SELLER.rep,
          mailer: sandboxOnly(createMailpitMailer(MAILPIT)),
          preferences: createPgPreferenceStore(db),
        },
        checkpointer: await createPostgresCheckpointer(db.$client),
      },
    };
  }

  it("pauses, survives a restart, then sends through Mailpit and records the review", async () => {
    const first = await server();
    const paused = await runCampaign(DEMO_ICP.query, first.options);
    expect(paused.status).toBe("awaiting_approval");
    const threadId = paused.threadId!;
    const saved = await saveCampaign(first.db, paused, { sellerId: SELLER.id });
    cleanup.push(() => first.db.delete(campaigns).where(eq(campaigns.id, saved.campaignId)));
    cleanup.push(() => first.db.delete(memories).where(eq(memories.sellerId, SELLER.id)));
    const checkpointer = first.options.checkpointer as { deleteThread(id: string): Promise<void> };
    cleanup.push(() => checkpointer.deleteThread(threadId));

    // A different process: new pool, new checkpointer. The paused run is still there.
    const second = await server();
    const reloaded = await loadCampaign(threadId, second.options);
    expect(reloaded?.approval?.drafts.map((d) => d.domain)).toEqual([
      "supportbay.example",
      "talentgrid.example",
    ]);

    const done = await resumeCampaign(
      threadId,
      {
        "supportbay.example": { action: "approve", subject: "SOC 2 for Supportbay, sooner" },
        "talentgrid.example": { action: "reject", reason: "Too long" },
      },
      second.options,
    );
    const review = await recordReview(second.db, done);
    expect(review).toMatchObject({ campaignId: saved.campaignId, sent: 1, rejected: 1, failed: 0 });

    // The email is in Mailpit, to the right person, as the rep edited it.
    const sent = done.delivery?.["supportbay.example"];
    if (sent?.status !== "sent") throw new Error(`expected a sent email, got ${sent?.status}`);
    cleanup.push(() =>
      fetch(`${MAILPIT}/api/v1/messages`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ IDs: [sent.messageId] }),
      }),
    );
    const message = (await (await fetch(`${MAILPIT}/api/v1/message/${sent.messageId}`)).json()) as {
      Subject: string;
      To: { Address: string }[];
      Text: string;
    };
    expect(message.Subject).toBe("SOC 2 for Supportbay, sooner");
    expect(message.To.map((t) => t.Address)).toEqual(["meera.iyer@supportbay.example"]);
    expect(message.Text).toMatch(/^Hi Meera,/);

    // The database has the decisions.
    const rows = await second.db
      .select({
        domain: companies.domain,
        status: emailDrafts.status,
        messageId: emailDrafts.messageId,
        decision: emailDrafts.decision,
        lead: leads.status,
      })
      .from(emailDrafts)
      .innerJoin(leads, eq(emailDrafts.leadId, leads.id))
      .innerJoin(companies, eq(leads.companyId, companies.id))
      .where(eq(leads.campaignId, saved.campaignId));
    const byDomain = Object.fromEntries(rows.map((r) => [r.domain, r]));
    expect(byDomain["supportbay.example"]).toMatchObject({
      status: "sent",
      messageId: sent.messageId,
      lead: "contacted",
      decision: { action: "approve", edited: true },
    });
    expect(byDomain["talentgrid.example"]).toMatchObject({
      status: "rejected",
      lead: "rejected",
      decision: { action: "reject", reason: "Too long" },
    });
    const [campaign] = await second.db
      .select({ status: campaigns.status })
      .from(campaigns)
      .where(eq(campaigns.id, saved.campaignId));
    expect(campaign?.status).toBe("completed");

    // Memory: the lesson is stored for this seller only.
    const learned = await second.db
      .select({ content: memories.content })
      .from(memories)
      .where(and(eq(memories.sellerId, SELLER.id), eq(memories.kind, "preference")));
    expect(learned.map((m) => m.content)).toEqual(["Keep the email to two short paragraphs."]);

    // And the thread is finished: resuming it again is refused, so nothing is sent twice.
    await expect(resumeCampaign(threadId, {}, second.options)).rejects.toThrow(
      "isn't waiting for a review",
    );
  }, 60_000);
});
