/**
 * Saves a research run: the company, every page it read (sources), and the verified signals,
 * each linked to the page that proves it (signals.source_id is NOT NULL in the schema).
 * Rejected signals are never stored. Re-researching a company replaces its earlier signals.
 */
import { createHash } from "node:crypto";

import { companies, eq, signals, sources, sql, type Database } from "@signalpulse/db";

import type { ResearchResult } from "./agent";

type SourceKind = typeof sources.$inferInsert.kind;

/** Classifies a page by its URL path (sandbox or real). */
export function sourceKind(url: string): SourceKind {
  if (/\/sandbox\/news\//.test(url)) return "news";
  if (/\/sandbox\/jobs\//.test(url)) return "job_board";
  const path = url.replace(/^.*?\/sandbox\/sites\/[^/]+/, "").replace(/^https?:\/\/[^/]+/, "");
  if (path === "" || path === "/") return "homepage";
  if (/^\/(security|trust|trust-center|compliance)(\/|$)/.test(path)) return "trust";
  if (/^\/pricing(\/|$)/.test(path)) return "pricing";
  if (/^\/(careers|jobs)(\/|$)/.test(path)) return "careers";
  if (/^\/blog(\/|$)/.test(path)) return "blog";
  if (/^\/(press|news|newsroom)(\/|$)/.test(path)) return "press";
  return "other";
}

const hash = (text: string) => createHash("sha256").update(text).digest("hex");

export interface SaveSummary {
  companyId: string;
  sources: number;
  signals: number;
}

export async function saveResearch(
  db: Database,
  result: ResearchResult,
  mode: "sandbox" | "live" = "sandbox",
): Promise<SaveSummary> {
  const report = result.report;
  return db.transaction(async (tx) => {
    const [company] = await tx
      .insert(companies)
      .values({
        domain: result.domain,
        name: report?.companyName ?? result.domain,
        description: report?.summary,
        mode,
      })
      .onConflictDoUpdate({
        target: companies.domain,
        set: {
          name: sql`excluded.name`,
          description: sql`coalesce(excluded.description, ${companies.description})`,
          updatedAt: new Date(),
        },
      })
      .returning({ id: companies.id });
    const companyId = company!.id;

    // Pages read, plus the URLs tech detection ran on (their evidence is markup, not text).
    const pages = [
      ...result.pagesRead.map((p) => ({ url: p.url, title: p.title, content: p.text })),
      ...result.techDetections
        .filter((t) => !result.pagesRead.some((p) => p.url === t.url))
        .map((t) => ({
          url: t.url,
          title: undefined,
          content: t.technologies.map((tech) => `${tech.name}: ${tech.evidence}`).join("\n"),
        })),
    ];
    const sourceIds = new Map<string, string>();
    for (const page of pages) {
      const [row] = await tx
        .insert(sources)
        .values({
          companyId,
          url: page.url,
          kind: sourceKind(page.url),
          title: page.title,
          content: page.content,
          contentHash: hash(page.content),
          mode,
        })
        .onConflictDoUpdate({
          target: [sources.url, sources.contentHash],
          set: { fetchedAt: new Date(), companyId },
        })
        .returning({ id: sources.id });
      sourceIds.set(page.url, row!.id);
    }

    await tx.delete(signals).where(eq(signals.companyId, companyId));
    const verified = result.checkedSignals.filter((c) => c.verdict.status === "verified");
    const rows = verified.flatMap((checked) => {
      const sourceId = sourceIds.get(checked.sourceUrl);
      if (!sourceId) return [];
      const exactQuote = checked.verdict.status === "verified" && checked.verdict.exactQuote;
      return [
        {
          companyId,
          sourceId,
          type: checked.signal.type,
          summary: checked.signal.summary,
          evidence: checked.signal.evidence,
          observedOn: checked.signal.observedOn,
          // A paraphrased quote is still supported, but less certain.
          confidence: exactQuote ? checked.signal.confidence : checked.signal.confidence * 0.8,
          data: { exactQuote, ...(result.traceId && { traceId: result.traceId }) },
        },
      ];
    });
    if (rows.length > 0) await tx.insert(signals).values(rows);

    return { companyId, sources: pages.length, signals: rows.length };
  });
}
