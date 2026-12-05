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

  const pool = new Pool({ connectionString: databaseUrl(connectionString), max: 5 });
  return drizzle({ client: pool, schema });
}

/**
 * The connection string as pasted, minus the wrapping a .env file allows: surrounding spaces
 * and quotes. A dashboard field (Vercel's) keeps quotes as part of the value, and node-postgres
 * then fails at the first query with an unrelated-looking DNS error, so they're removed here and
 * anything that still isn't a Postgres URL fails at once, saying why.
 */
export function databaseUrl(raw: string): string {
  const url = raw
    .trim()
    .replace(/^(["'])([\s\S]*)\1$/, "$2")
    .trim();
  let parsed: URL | undefined;
  try {
    parsed = new URL(url);
  } catch {
    // reported below
  }
  if (!parsed || !/^postgres(ql)?:$/.test(parsed.protocol) || !parsed.hostname) {
    throw new Error(
      "DATABASE_URL isn't a Postgres connection string. It should look like " +
        "postgresql://USER:PASSWORD@HOST/DATABASE?sslmode=require (no quotes, no `psql`).",
    );
  }
  return url;
}
