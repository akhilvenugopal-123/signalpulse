/**
 * The sandbox's fixed "today". Every date-relative rule ("raised in the last 6 months") is
 * evaluated against this date, so evals give the same answer whenever they run.
 */
export const SANDBOX_AS_OF = "2026-11-15";

export const SANDBOX_BASE_PATH = "/sandbox";

/** Fictional outlet and job board names used across the sandbox. */
export const NEWS_OUTLET = "The Sandbox Ledger";
export const JOB_BOARD = "Sandbox Jobs";

export function sitePath(domain: string, path = "/"): string {
  return `${SANDBOX_BASE_PATH}/sites/${domain}${path === "/" ? "" : path}`;
}

export function newsPath(slug: string): string {
  return `${SANDBOX_BASE_PATH}/news/${slug}`;
}

export function jobPath(id: string): string {
  return `${SANDBOX_BASE_PATH}/jobs/${id}`;
}
