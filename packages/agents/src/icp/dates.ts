import type { Icp } from "./schema";

/**
 * The calendar date `months` months before `isoDate` (YYYY-MM-DD), in UTC. Clamps to the end of
 * shorter months: 6 months before 2026-08-31 is 2026-02-28, not March 3rd.
 */
export function monthsBefore(isoDate: string, months: number): string {
  const [year, month, day] = isoDate.split("-").map(Number) as [number, number, number];
  const target = new Date(Date.UTC(year, month - 1 - months, 1));
  const lastDay = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
  ).getUTCDate();
  target.setUTCDate(Math.min(day, lastDay));
  return target.toISOString().slice(0, 10);
}

/**
 * Earliest funding date the ICP allows, or null when it doesn't filter on funding. `asOf` is
 * "today": the real date in live mode, SANDBOX_AS_OF in sandbox mode.
 */
export function fundedSince(icp: Pick<Icp, "fundedWithinMonths">, asOf: string): string | null {
  return icp.fundedWithinMonths === null ? null : monthsBefore(asOf, icp.fundedWithinMonths);
}
