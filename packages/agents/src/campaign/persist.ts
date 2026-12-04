/**
 * Saves a campaign: the campaign row (request, ICP, seller, trace), each researched company's
 * sources and verified signals (via saveResearch), and one lead per company with its score
 * breakdown. Companies the CRM ruled out are saved as disqualified leads with the reason, so the
 * rep can see why they're missing.
 */
import { campaigns, companies, leads, sql, type Database } from "@signalpulse/db";

import { saveResearch } from "../research/persist";
import type { CampaignResult } from "./pipeline";
import type { Candidate } from "./prospect";

export interface SavedCampaign {
  campaignId: string;
  leads: number;
  signals: number;
}

function campaignName(request: string): string {
  const firstSentence = request.split(/(?<=[.!?])\s/)[0] ?? request;
  return firstSentence.length > 80 ? `${firstSentence.slice(0, 79)}…` : firstSentence;
}

async function upsertCandidate(
  db: Database,
  candidate: Candidate,
  mode: "sandbox" | "live",
): Promise<string> {
  const [row] = await db
    .insert(companies)
    .values({
      domain: candidate.domain,
      name: candidate.name,
      industry: candidate.industry,
      hqLocation: candidate.hq,
      employeeCount: candidate.employeeCount,
      fundingStage: candidate.latestFunding.round,
      mode,
    })
    .onConflictDoUpdate({
      target: companies.domain,
      set: {
        industry: sql`excluded.industry`,
        hqLocation: sql`excluded.hq_location`,
        employeeCount: sql`excluded.employee_count`,
        fundingStage: sql`excluded.funding_stage`,
        updatedAt: new Date(),
      },
    })
    .returning({ id: companies.id });
  return row!.id;
}

export async function saveCampaign(
  db: Database,
  result: CampaignResult,
  options: { sellerId: string; mode?: "sandbox" | "live" },
): Promise<SavedCampaign> {
  const mode = options.mode ?? "sandbox";
  const [campaign] = await db
    .insert(campaigns)
    .values({
      name: campaignName(result.request),
      query: result.request,
      icp: result.icp as unknown as Record<string, unknown>,
      // Day 5 adds human review; until then a finished run is complete.
      status: "completed",
      mode,
      sellerId: options.sellerId,
      traceId: result.traceId,
    })
    .returning({ id: campaigns.id });
  const campaignId = campaign!.id;

  let signals = 0;
  const rows: (typeof leads.$inferInsert)[] = [];

  for (const lead of result.leads) {
    const candidate = result.prospect.candidates.find((c) => c.domain === lead.domain)!;
    const companyId = await upsertCandidate(db, candidate, mode);
    const outcome = result.research[lead.domain];
    if (outcome?.status === "done" && outcome.result.report) {
      const saved = await saveResearch(db, outcome.result, mode);
      signals += saved.signals;
    }
    rows.push({
      campaignId,
      companyId,
      icpScore: lead.score,
      scoreBreakdown: {
        items: lead.items,
        reasons: lead.reasons,
        ...(outcome?.status === "done" && {
          qualification: outcome.result.qualification,
          injectionFindings: outcome.result.findings,
          traceId: outcome.result.traceId,
        }),
      },
      status: lead.status,
      disqualifyReason: lead.reasons.join("; ") || null,
    });
  }

  for (const excluded of result.prospect.excluded) {
    const companyId = await upsertCandidate(db, excluded.candidate, mode);
    rows.push({
      campaignId,
      companyId,
      status: "disqualified",
      disqualifyReason: excluded.reason,
      scoreBreakdown: { crm: excluded.crm },
    });
  }

  if (rows.length > 0) await db.insert(leads).values(rows);
  return { campaignId, leads: rows.length, signals };
}
