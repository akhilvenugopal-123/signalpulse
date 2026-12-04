/**
 * Where paused campaigns live: LangGraph's Postgres checkpointer, in its own `langgraph`
 * schema next to the app's tables. A run waiting for the rep's review survives restarts and
 * deploys, and resumes from exactly where it stopped.
 */
import { PostgresSaver } from "@langchain/langgraph-checkpoint-postgres";

export const CHECKPOINT_SCHEMA = "langgraph";

/** Shares the app's connection pool; creates its tables the first time. */
export async function createPostgresCheckpointer(
  pool: ConstructorParameters<typeof PostgresSaver>[0],
): Promise<PostgresSaver> {
  const saver = new PostgresSaver(pool, undefined, { schema: CHECKPOINT_SCHEMA });
  await saver.setup();
  return saver;
}
