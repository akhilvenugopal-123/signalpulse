/**
 * The hosted demo's mail system: an outbox table in Postgres. Where there's no Mailpit (on
 * Vercel), approved emails are "sent" here instead and read back at /outbox. It implements the
 * same Mailer interface, so the pipeline, the sandbox-only guard and exactly-once sending don't
 * change.
 */
import { desc, eq, outboxMessages, type Database, type OutboxMessage } from "@signalpulse/db";

import type { Mailer } from "./mailer";

export function createOutboxMailer(db: Database): Mailer {
  return {
    async send(email) {
      const [row] = await db
        .insert(outboxMessages)
        .values({
          fromName: email.from.name,
          fromEmail: email.from.email,
          toName: email.to.name,
          toEmail: email.to.email,
          subject: email.subject,
          text: email.text,
          ...(email.headers && { headers: email.headers }),
        })
        .returning({ id: outboxMessages.id });
      return { messageId: row!.id };
    },
  };
}

/** The newest emails first. */
export function listOutbox(db: Database, limit = 50): Promise<OutboxMessage[]> {
  return db.select().from(outboxMessages).orderBy(desc(outboxMessages.sentAt)).limit(limit);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** One email by its message id; undefined if there's no such email (or the id isn't one). */
export async function findOutboxMessage(
  db: Database,
  id: string,
): Promise<OutboxMessage | undefined> {
  if (!UUID.test(id)) return undefined;
  const [row] = await db.select().from(outboxMessages).where(eq(outboxMessages.id, id));
  return row;
}
