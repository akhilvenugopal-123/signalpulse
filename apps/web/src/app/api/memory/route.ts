/**
 * Renders no UI: the rep's learned preferences (long-term memory). GET lists them; DELETE
 * ?id=<id> forgets one, so the next campaign's copywriter no longer follows it.
 */
import { connection } from "next/server";

import { forgetPreference, listPreferences } from "@/lib/campaign-runtime";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function problem(status: number, error: string): Response {
  return Response.json({ error }, { status });
}

export async function GET(): Promise<Response> {
  // Always at request time: it reads the database (and must never run during the build).
  await connection();
  try {
    const preferences = await listPreferences();
    return Response.json({
      preferences: preferences.map(({ id, content, createdAt }) => ({ id, content, createdAt })),
    });
  } catch (error) {
    return problem(503, error instanceof Error ? error.message : String(error));
  }
}

export async function DELETE(request: Request): Promise<Response> {
  const id = new URL(request.url).searchParams.get("id") ?? "";
  if (!UUID.test(id)) return problem(400, "That isn't a preference id.");
  try {
    return (await forgetPreference(id))
      ? new Response(null, { status: 204 })
      : problem(404, "No such preference.");
  } catch (error) {
    return problem(503, error instanceof Error ? error.message : String(error));
  }
}
