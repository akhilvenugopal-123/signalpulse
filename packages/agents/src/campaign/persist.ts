/**
 * Saves a campaign: the campaign row (request, ICP, seller, trace), each researched company's
 * sources and verified signals (via saveResearch), and one lead per company with its score
 * breakdown. Companies the CRM ruled out are saved as disqualified leads with the reason, so the
 * rep can see why they're missing. Each qualified lead's email is saved as a draft with what it
 * cites and its review history, and the lead waits for a human's approval.
 *
 * After the rep's review, recordReview() updates the same rows: what was sent, to whom and when,
 * what the rep changed, and what they rejected and why.
 */
import {
  campaigns,
  caseStudies,
  companies,
  and,
  desc,
  emailDrafts,
  eq,
  inArray,
  isNotNull,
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
      status: result.status === "awaiting_approval" ? "awaiting_review" : "completed",
      mode,
      sellerId: options.sellerId,
      traceId: result.traceId,
      threadId: result.threadId,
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
  const recipientFor = (domain: string) =>
    (result.approval?.drafts.find((d) => d.domain === domain)?.to as
      Record<string, unknown> | null | undefined) ?? null;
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
          recipient: recipientFor(outreach.domain),
        },
      ];
    });
    if (draftRows.length > 0) await db.insert(emailDrafts).values(draftRows);
    drafts = draftRows.length;
  }

  return { campaignId, leads: rows.length, signals, drafts };
}

export interface RecordedReview {
  campaignId: string;
  sent: number;
  rejected: number;
  failed: number;
}

/**
 * Saves the rep's review of a campaign saved earlier (found by its thread id): each draft's
 * decision and what happened to it, and each lead's new status.
 */
export async function recordReview(db: Database, result: CampaignResult): Promise<RecordedReview> {
  if (!result.threadId) throw new Error("The campaign has no thread id to find it by.");
  const [campaign] = await db
    .select({ id: campaigns.id })
    .from(campaigns)
    .where(eq(campaigns.threadId, result.threadId));
  if (!campaign) throw new Error(`No saved campaign for thread ${result.threadId}.`);

  const rows = await db
    .select({
      draftId: emailDrafts.id,
      leadId: leads.id,
      domain: companies.domain,
      subject: emailDrafts.subject,
      body: emailDrafts.body,
    })
    .from(emailDrafts)
    .innerJoin(leads, eq(emailDrafts.leadId, leads.id))
    .innerJoin(companies, eq(leads.companyId, companies.id))
    .where(eq(leads.campaignId, campaign.id));

  const counts = { sent: 0, rejected: 0, failed: 0 };
  const decidedAt = new Date().toISOString();
  for (const row of rows) {
    const outcome = result.delivery?.[row.domain];
    if (!outcome || outcome.status === "skipped") continue;
    const original = { subject: row.subject, body: row.body };
    if (outcome.status === "rejected") {
      counts.rejected++;
      await db
        .update(emailDrafts)
        .set({
          status: "rejected",
          decision: { action: "reject", reason: outcome.reason ?? null, decidedAt },
        })
        .where(eq(emailDrafts.id, row.draftId));
      await db.update(leads).set({ status: "rejected" }).where(eq(leads.id, row.leadId));
      continue;
    }
    const decision = {
      action: "approve",
      edited: outcome.edited,
      ...(outcome.edited && { original }),
      decidedAt,
    };
    if (outcome.status === "sent") {
      counts.sent++;
      await db
        .update(emailDrafts)
        .set({
          status: "sent",
          subject: outcome.subject,
          body: outcome.body,
          recipient: { ...outcome.to },
          decision: { ...decision, sentText: outcome.text },
          sentAt: new Date(outcome.sentAt),
          messageId: outcome.messageId,
        })
        .where(eq(emailDrafts.id, row.draftId));
      await db.update(leads).set({ status: "contacted" }).where(eq(leads.id, row.leadId));
    } else {
      // Approved, but the send failed: it stays approved, with the error, for another try.
      counts.failed++;
      await db
        .update(emailDrafts)
        .set({
          status: "approved",
          subject: outcome.subject,
          body: outcome.body,
          decision: { ...decision, error: outcome.error },
        })
        .where(eq(emailDrafts.id, row.draftId));
      await db.update(leads).set({ status: "approved" }).where(eq(leads.id, row.leadId));
    }
  }
  await db.update(campaigns).set({ status: "completed" }).where(eq(campaigns.id, campaign.id));
  return { campaignId: campaign.id, ...counts };
}

export interface PendingReview {
  campaignId: string;
  threadId: string;
  name: string;
  createdAt: string;
  /** Emails waiting for the rep. */
  drafts: number;
}

/** Campaigns paused for the rep's review, newest first: the approval queue. */
export async function pendingReviews(db: Database, sellerId: string): Promise<PendingReview[]> {
  const rows = await db
    .select({
      campaignId: campaigns.id,
      threadId: campaigns.threadId,
      name: campaigns.name,
      createdAt: campaigns.createdAt,
      drafts: sql<number>`count(${emailDrafts.id})::int`,
    })
    .from(campaigns)
    .leftJoin(leads, eq(leads.campaignId, campaigns.id))
    .leftJoin(emailDrafts, eq(emailDrafts.leadId, leads.id))
    .where(
      and(
        eq(campaigns.sellerId, sellerId),
        eq(campaigns.status, "awaiting_review"),
        isNotNull(campaigns.threadId),
      ),
    )
    .groupBy(campaigns.id)
    .orderBy(desc(campaigns.createdAt))
    .limit(20);
  return rows.map((row) => ({
    campaignId: row.campaignId,
    threadId: row.threadId!,
    name: row.name,
    createdAt: row.createdAt.toISOString(),
    drafts: row.drafts,
  }));
}
