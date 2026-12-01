import type { SandboxResponse } from "@signalpulse/sandbox";

const NO_INDEX = { "x-robots-tag": "noindex, nofollow" };

/** Turns a rendered sandbox page into an HTTP response, or a 404 when the path doesn't exist. */
export function toHttpResponse(result: SandboxResponse | null): Response {
  if (!result) {
    return new Response("Not found in the sandbox.", {
      status: 404,
      headers: { "content-type": "text/plain; charset=utf-8", ...NO_INDEX },
    });
  }
  return new Response(result.body, {
    status: 200,
    headers: { "content-type": result.contentType, ...result.headers },
  });
}

/** JSON response for the sandbox data APIs. */
export function sandboxJson(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: NO_INDEX });
}

export function clampInt(value: string | null, fallback: number, min: number, max: number): number {
  const parsed = Number.parseInt(value ?? "", 10);
  if (Number.isNaN(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

export function optionalInt(value: string | null): number | undefined {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isNaN(parsed) ? undefined : parsed;
}

/** Empty strings count as "not provided". */
export function optionalString(value: string | null): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function optionalIsoDate(value: string | null): string | undefined | "invalid" {
  const trimmed = optionalString(value);
  if (trimmed === undefined) return undefined;
  return ISO_DATE.test(trimmed) ? trimmed : "invalid";
}
