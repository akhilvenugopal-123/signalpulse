import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import * as schema from "./schema";

export type Database = NodePgDatabase<typeof schema> & { $client: Pool };

/**
 * Creates a Drizzle client over node-postgres.
 *
 * node-postgres (`pg`) is used rather than a serverless-only driver because LangGraph's Postgres
 * checkpointer also uses `pg`, so the app talks to the database one way everywhere: local Docker,
 * Neon from Vercel functions, and scripts. On Neon, pass the pooled connection string.
 *
 * Close the pool with `db.$client.end()` in scripts.
 */
export function createDb(connectionString = process.env.DATABASE_URL): Database {
  if (!connectionString) {
    throw new Error(
      "DATABASE_URL is not set. Copy .env.example to .env at the repo root (local Docker) " +
        "or set it in Vercel (Neon).",
    );
  }

  const pool = new Pool({ connectionString, max: 5 });
  return drizzle({ client: pool, schema });
}
