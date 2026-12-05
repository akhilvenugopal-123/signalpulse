/**
 * The outbox on a real Postgres (the hosted demo's mail system). Opt in with LIVE_INFRA=1 and
 * the database up (pnpm db:up, pnpm db:migrate):
 *
 *   LIVE_INFRA=1 pnpm --filter @signalpulse/agents exec vitest run src/outreach/outbox.infra.test.ts
 */
import { loadRootEnv } from "@signalpulse/llm/env";
import { createDb, eq, outboxMessages, type Database } from "@signalpulse/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { sandboxOnly } from "./mailer";
import { createOutboxMailer, findOutboxMessage, listOutbox } from "./outbox";

describe.skipIf(!process.env.LIVE_INFRA)("outbox on Postgres", () => {
  // Connect in beforeAll, not here: a skipped describe's body still runs (to collect its
  // tests), and without a database that would fail the whole test run.
  let db: Database;
  const sent: string[] = [];

  beforeAll(() => {
    loadRootEnv();
    db = createDb();
  });

  afterAll(async () => {
    if (!db) return;
    for (const id of sent) await db.delete(outboxMessages).where(eq(outboxMessages.id, id));
    await db.$client.end();
  });

  it("keeps exactly what the mailer was handed, and reads it back by message id", async () => {
    const mailer = sandboxOnly(createOutboxMailer(db));
    const { messageId } = await mailer.send({
      from: { name: "Priya Sharma", email: "priya@acmetrust.example" },
      to: { name: "Meera Iyer", email: "meera.iyer@supportbay.example" },
      subject: "SOC 2, sooner",
      text: "Hi Meera,\n\nShort and filled in.\n\nPriya Sharma",
      headers: { "X-SignalPulse-Lead": "supportbay.example" },
    });
    sent.push(messageId);

    const email = await findOutboxMessage(db, messageId);
    expect(email).toMatchObject({
      toEmail: "meera.iyer@supportbay.example",
      subject: "SOC 2, sooner",
      text: "Hi Meera,\n\nShort and filled in.\n\nPriya Sharma",
      headers: { "X-SignalPulse-Lead": "supportbay.example" },
    });
    expect((await listOutbox(db))[0]?.id).toBe(messageId);
  });

  it("still refuses real addresses, and finds nothing for ids that aren't one", async () => {
    const mailer = sandboxOnly(createOutboxMailer(db));
    await expect(
      mailer.send({
        from: { name: "Priya", email: "priya@acmetrust.example" },
        to: { name: "Someone", email: "someone@gmail.com" },
        subject: "x",
        text: "x",
      }),
    ).rejects.toThrow("only sends to .example addresses");
    expect(
      await findOutboxMessage(db, "not-a-uuid'; drop table outbox_messages;--"),
    ).toBeUndefined();
    expect(await findOutboxMessage(db, crypto.randomUUID())).toBeUndefined();
  });
});
