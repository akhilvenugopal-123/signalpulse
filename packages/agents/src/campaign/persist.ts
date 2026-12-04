/**
 * Saves a campaign: the campaign row (request, ICP, seller, trace), each researched company's
 * sources and verified signals (via saveResearch), and one lead per company with its score
 * breakdown. Companies the CRM ruled out are saved as disqualified leads with the reason, so the
 * rep can see why they're missing. Each qualified lead's email is saved as a draft with what it
 * cites and its review history, and the lead waits for a human's approval.
 */
import {
  campaigns,
  caseStudies,
  companies,
  emailDrafts,
  inArray,
  leads,
  sql,
  type Database,
} from "@signalpulse/db";

import type { OutreachResult } from "../outreach/writer";
import { saveResearch } from "../research/persist";
import type { CampaignResult } from "./pipeline";
import type { Candidate } from "./prospect";

export interface SavedCampaign {
  campaignId: string;
  leads: number;
  signals: number;
  drafts: number;
}

/** What the draft row records about where the email's claims come from. */
function citations(outreach: OutreachResult): Record<string, unknown> {
  const used = new Set(outreach.email.factIds);
  return {
    facts: outreach.facts.filter((f) => used.has(f.id)),
    caseStudy: outreach.email.caseStudy,
    retrieval: {
      query: outreach.retrieval.query,
      reranked: outreach.retrieval.reranked,
      caseStudies: outreach.retrieval.caseStudies.map((s) => ({
        slug: s.slug,
        rank: s.rank,
        fusedRank: s.fusedRank,
        methodRanks: s.methodRanks,
        rerankScore: s.rerankScore,
        rerankReason: s.rerankReason,
      })),
    },
  };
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
  /** Emails to save once their leads exist, keyed by company id. */
  const emails = new Map<string, OutreachResult>();

  for (const lead of result.leads) {
    const candidate = result.prospect.candidates.find((c) => c.domain === lead.domain)!;
    const companyId = await upsertCandidate(db, candidate, mode);
    const outcome = result.research[lead.domain];
    if (outcome?.status === "done" && outcome.result.report) {
      const saved = await saveResearch(db, outcome.result, mode);
      signals += saved.signals;
    }
    const outreach = result.outreach?.[lead.domain];
    if (outreach?.status === "done") emails.set(companyId, outreach.result);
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
      // A drafted email puts the lead in the human review queue (day 5).
      status: emails.has(companyId) ? "awaiting_approval" : lead.status,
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

  const saved =
    rows.length > 0
      ? await db.insert(leads).values(rows).returning({ id: leads.id, companyId: leads.companyId })
      : [];

  let drafts = 0;
  if (emails.size > 0) {
    const slugs = [...new Set([...emails.values()].map((o) => o.email.caseStudy))];
    const studyIds = new Map(
      (
        await db
          .select({ id: caseStudies.id, slug: caseStudies.slug })
          .from(caseStudies)
          .where(inArray(caseStudies.slug, slugs))
      ).map((row) => [row.slug, row.id]),
    );
    const draftRows = saved.flatMap((lead) => {
      const outreach = emails.get(lead.companyId);
      if (!outreach) return [];
      return [
        {
          leadId: lead.id,
          subject: outreach.email.subject,
          body: outreach.email.body,
          status:
            outreach.status === "ready" ? ("awaiting_approval" as const) : ("flagged" as const),
          caseStudyId: studyIds.get(outreach.email.caseStudy) ?? null,
          citations: citations(outreach),
          review: { rounds: outreach.rounds } as unknown as Record<string, unknown>,
          revisions: outreach.rounds.length - 1,
          model: outreach.model,
        },
      ];
    });
    if (draftRows.length > 0) await db.insert(emailDrafts).values(draftRows);
    drafts = draftRows.length;
  }

  return { campaignId, leads: rows.length, signals, drafts };
}
