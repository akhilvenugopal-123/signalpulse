/**
 * Renders no UI: the approval queue. Lists the campaigns paused for the rep's review, newest
 * first; the /campaign page reopens one by its thread id.
 */
import { connection } from "next/server";

import { listPendingReviews } from "@/lib/campaign-runtime";

export async function GET(): Promise<Response> {
  // Always at request time: it reads the database (and must never run during the build).
  await connection();
  try {
    return Response.json({ campaigns: await listPendingReviews() });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : String(error) },
      { status: 503 },
    );
  }
}
