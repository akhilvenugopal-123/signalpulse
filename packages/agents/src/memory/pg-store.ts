/** The preference store on Postgres: the `memories` table, one row per learned preference. */
import { and, desc, eq, memories, type Database } from "@signalpulse/db";

import { PREFERENCES_IN_PROMPT, type Preference, type PreferenceStore } from "./preferences";

const KIND = "preference";

function toPreference(row: typeof memories.$inferSelect): Preference {
  return {
    id: row.id,
    content: row.content,
    createdAt: row.createdAt.toISOString(),
    ...(row.source && { source: row.source }),
  };
}

export function createPgPreferenceStore(db: Database): PreferenceStore {
  return {
    async recall(sellerId, limit = PREFERENCES_IN_PROMPT) {
      const rows = await db
        .select()
        .from(memories)
        .where(and(eq(memories.sellerId, sellerId), eq(memories.kind, KIND)))
        .orderBy(desc(memories.createdAt))
        .limit(limit);
      return rows.map(toPreference);
    },
    async remember(sellerId, items) {
      if (items.length === 0) return [];
      const rows = await db
        .insert(memories)
        .values(
          items.map((item) => ({
            sellerId,
            kind: KIND,
            content: item.content,
            source: item.source,
          })),
        )
        .returning();
      return rows.map(toPreference);
    },
    async forget(sellerId, id) {
      const deleted = await db
        .delete(memories)
        .where(and(eq(memories.id, id), eq(memories.sellerId, sellerId)))
        .returning({ id: memories.id });
      return deleted.length > 0;
    },
  };
}
