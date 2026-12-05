import { relations, sql, type SQL } from "drizzle-orm";
import {
  check,
  customType,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  real,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  vector,
} from "drizzle-orm/pg-core";

/**
 * 768 dimensions works for both embedding providers: Ollama `nomic-embed-text` (native 768) and
 * Gemini embeddings (requested with outputDimensionality = 768). It also stays well under
 * pgvector's 2,000-dimension limit for HNSW indexes.
 */
export const EMBEDDING_DIMENSIONS = 768;

const tsvector = customType<{ data: string }>({
  dataType: () => "tsvector",
});

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

// ---------------------------------------------------------------------------
// Enums
// ---------------------------------------------------------------------------

/** Sandbox = the fictional internet served by the app. Live = the real web. */
export const dataModeEnum = pgEnum("data_mode", ["sandbox", "live"]);

export const campaignStatusEnum = pgEnum("campaign_status", [
  "draft",
  "running",
  "awaiting_review",
  "completed",
  "failed",
]);

/** "trust" = a company's security / trust page, where SOC 2 status usually lives. */
export const sourceKindEnum = pgEnum("source_kind", [
  "homepage",
  "pricing",
  "trust",
  "careers",
  "blog",
  "press",
  "news",
  "job_board",
  "other",
]);

/** Company-level signals only. No signal type describes an individual person. */
export const signalTypeEnum = pgEnum("signal_type", [
  "funding",
  "hiring",
  "tech_stack",
  "product",
  "customer_win",
  "compliance",
  "expansion",
  "other",
]);

export const leadStatusEnum = pgEnum("lead_status", [
  "researching",
  "qualified",
  "disqualified",
  "awaiting_approval",
  "approved",
  "rejected",
  "exported",
  /** The approved email was sent. */
  "contacted",
]);

/**
 * An outreach email's review state. "awaiting_approval": passed the critic, waiting for a human.
 * "flagged": still failed the critic after the last rewrite, so a human has to fix it first.
 */
export const draftStatusEnum = pgEnum("draft_status", [
  "awaiting_approval",
  "flagged",
  "approved",
  "rejected",
  "sent",
]);

// ---------------------------------------------------------------------------
// Tables
// ---------------------------------------------------------------------------

/** One run of "find companies matching this ICP". */
export const campaigns = pgTable("campaigns", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  /** The rep's original sentence, kept verbatim. */
  query: text("query").notNull(),
  /** Structured ICP parsed from `query` (shape defined with Zod in the llm package, step 4). */
  icp: jsonb("icp").$type<Record<string, unknown>>(),
  status: campaignStatusEnum("status").notNull().default("draft"),
  mode: dataModeEnum("mode").notNull().default("sandbox"),
  /** Which seller profile ran it, e.g. "acme-trust". */
  sellerId: text("seller_id"),
  /** Langfuse trace of the run, for a "view trace" link. */
  traceId: text("trace_id"),
  /** The LangGraph thread: a run paused for approval resumes from its checkpoint by this id. */
  threadId: text("thread_id").unique(),
  ...timestamps,
});

export const companies = pgTable(
  "companies",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Normalized domain, e.g. "supportbay.example". */
    domain: text("domain").notNull(),
    name: text("name").notNull(),
    description: text("description"),
    industry: text("industry"),
    hqLocation: text("hq_location"),
    employeeCount: integer("employee_count"),
    fundingStage: text("funding_stage"),
    mode: dataModeEnum("mode").notNull().default("sandbox"),
    ...timestamps,
  },
  (t) => [uniqueIndex("companies_domain_key").on(t.domain)],
);

/** A fetched page or search result. Every signal must point at one of these. */
export const sources = pgTable(
  "sources",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id").references(() => companies.id, { onDelete: "cascade" }),
    url: text("url").notNull(),
    kind: sourceKindEnum("kind").notNull(),
    title: text("title"),
    /** Cleaned page text. Nulled out after the retention period; extracted facts stay. */
    content: text("content"),
    contentHash: text("content_hash").notNull(),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
    mode: dataModeEnum("mode").notNull().default("sandbox"),
  },
  (t) => [
    uniqueIndex("sources_url_content_hash_key").on(t.url, t.contentHash),
    index("sources_company_id_idx").on(t.companyId),
  ],
);

/** A verified buying signal. `source_id` is NOT NULL: no signal exists without evidence. */
export const signals = pgTable(
  "signals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    sourceId: uuid("source_id")
      .notNull()
      .references(() => sources.id, { onDelete: "cascade" }),
    type: signalTypeEnum("type").notNull(),
    /** Human-readable claim, e.g. "$12M Series A, Aug 2026". */
    summary: text("summary").notNull(),
    /** The exact snippet from the source that supports the claim. */
    evidence: text("evidence").notNull(),
    /** Structured detail, e.g. { amountUsd: 12000000, round: "Series A" }. */
    data: jsonb("data").$type<Record<string, unknown>>(),
    /** When the event happened (not when we found it). */
    observedOn: date("observed_on"),
    confidence: real("confidence").notNull(),
    createdAt: timestamps.createdAt,
  },
  (t) => [
    index("signals_company_id_idx").on(t.companyId),
    index("signals_type_idx").on(t.type),
    check("signals_confidence_range", sql`${t.confidence} >= 0 AND ${t.confidence} <= 1`),
  ],
);

/** A company inside a campaign: scored, drafted, approved or not. */
export const leads = pgTable(
  "leads",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => campaigns.id, { onDelete: "cascade" }),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    icpScore: integer("icp_score"),
    scoreBreakdown: jsonb("score_breakdown").$type<Record<string, unknown>>(),
    status: leadStatusEnum("status").notNull().default("researching"),
    disqualifyReason: text("disqualify_reason"),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("leads_campaign_company_key").on(t.campaignId, t.companyId),
    index("leads_status_idx").on(t.status),
    check("leads_icp_score_range", sql`${t.icpScore} BETWEEN 0 AND 100`),
  ],
);

/** The (fictional) seller's proof points, cited in outreach. */
export const caseStudies = pgTable(
  "case_studies",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    slug: text("slug").notNull(),
    title: text("title").notNull(),
    customerName: text("customer_name").notNull(),
    industry: text("industry").notNull(),
    techStack: text("tech_stack")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    summary: text("summary").notNull(),
    body: text("body").notNull(),
    /** Headline results, e.g. { pageLoadReductionPct: 38 }. */
    metrics: jsonb("metrics").$type<Record<string, unknown>>(),
    ...timestamps,
  },
  (t) => [uniqueIndex("case_studies_slug_key").on(t.slug)],
);

/**
 * Retrieval unit for hybrid search. Belongs to exactly one case study or one source page.
 * `embedding` powers vector search; `tsv` (generated) powers keyword search.
 */
export const chunks = pgTable(
  "chunks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    caseStudyId: uuid("case_study_id").references(() => caseStudies.id, { onDelete: "cascade" }),
    sourceId: uuid("source_id").references(() => sources.id, { onDelete: "cascade" }),
    ordinal: integer("ordinal").notNull(),
    content: text("content").notNull(),
    tokenCount: integer("token_count"),
    embedding: vector("embedding", { dimensions: EMBEDDING_DIMENSIONS }),
    /** Vectors from different models are not comparable, so queries filter on this. */
    embeddingModel: text("embedding_model"),
    tsv: tsvector("tsv").generatedAlwaysAs(
      (): SQL => sql`to_tsvector('english', ${chunks.content})`,
    ),
    createdAt: timestamps.createdAt,
  },
  (t) => [
    index("chunks_embedding_hnsw_idx").using("hnsw", t.embedding.op("vector_cosine_ops")),
    index("chunks_tsv_gin_idx").using("gin", t.tsv),
    index("chunks_case_study_id_idx").on(t.caseStudyId),
    index("chunks_source_id_idx").on(t.sourceId),
    check("chunks_one_owner", sql`num_nonnulls(${t.caseStudyId}, ${t.sourceId}) = 1`),
  ],
);

/** An outreach email for one lead, written by the copywriter and reviewed by the critic. */
export const emailDrafts = pgTable(
  "email_drafts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    leadId: uuid("lead_id")
      .notNull()
      .references(() => leads.id, { onDelete: "cascade" }),
    subject: text("subject").notNull(),
    body: text("body").notNull(),
    status: draftStatusEnum("status").notNull().default("awaiting_approval"),
    /** The case study the email cites as proof. */
    caseStudyId: uuid("case_study_id").references(() => caseStudies.id, { onDelete: "set null" }),
    /** The facts and case study the email cites, and the retrieval results it chose from. */
    citations: jsonb("citations").$type<Record<string, unknown>>(),
    /** Every draft and critique round: rule violations, the critic's scores and feedback. */
    review: jsonb("review").$type<Record<string, unknown>>(),
    /** Rewrites after the first draft. */
    revisions: integer("revisions").notNull().default(0),
    model: text("model"),
    /** Who it goes to: name, title, email. */
    recipient: jsonb("recipient").$type<Record<string, unknown>>(),
    /**
     * The rep's decision: approve or reject, the reason, and, when they edited it, the
     * copywriter's original subject and body (subject and body hold what was sent).
     */
    decision: jsonb("decision").$type<Record<string, unknown>>(),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    /** The mail system's id for the sent message. */
    messageId: text("message_id"),
    ...timestamps,
  },
  (t) => [
    index("email_drafts_lead_id_idx").on(t.leadId),
    index("email_drafts_status_idx").on(t.status),
  ],
);

/**
 * Long-term memory per seller. "preference": how the rep likes emails written, learned from
 * their edits and rejections and given to the copywriter on later campaigns.
 */
export const memories = pgTable(
  "memories",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sellerId: text("seller_id").notNull(),
    kind: text("kind").notNull().default("preference"),
    content: text("content").notNull(),
    /** Where it was learned (campaign thread, lead, edit or rejection). */
    source: jsonb("source").$type<Record<string, unknown>>(),
    ...timestamps,
  },
  (t) => [index("memories_seller_kind_idx").on(t.sellerId, t.kind, t.createdAt)],
);

/**
 * The hosted demo's outbox: emails the app "sent" where there's no Mailpit. It plays the mail
 * system's part, so it keeps exactly what the mailer was handed (merge fields filled), not a
 * copy rebuilt from the draft. Only sandbox .example addresses ever reach it.
 */
export const outboxMessages = pgTable(
  "outbox_messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    fromName: text("from_name").notNull(),
    fromEmail: text("from_email").notNull(),
    toName: text("to_name").notNull(),
    toEmail: text("to_email").notNull(),
    subject: text("subject").notNull(),
    text: text("text").notNull(),
    headers: jsonb("headers").$type<Record<string, string>>(),
    sentAt: timestamp("sent_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("outbox_messages_sent_at_idx").on(t.sentAt)],
);

/** Cached tool results (search, fetch, tech detection) to protect free-tier quotas. */
export const toolCache = pgTable(
  "tool_cache",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tool: text("tool").notNull(),
    /** Hash of the normalized tool input. */
    inputHash: text("input_hash").notNull(),
    input: jsonb("input").notNull(),
    output: jsonb("output").notNull(),
    mode: dataModeEnum("mode").notNull(),
    createdAt: timestamps.createdAt,
    expiresAt: timestamp("expires_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("tool_cache_tool_input_mode_key").on(t.tool, t.inputHash, t.mode)],
);

// ---------------------------------------------------------------------------
// Relations (for Drizzle's relational query API)
// ---------------------------------------------------------------------------

export const campaignsRelations = relations(campaigns, ({ many }) => ({
  leads: many(leads),
}));

export const companiesRelations = relations(companies, ({ many }) => ({
  sources: many(sources),
  signals: many(signals),
  leads: many(leads),
}));

export const sourcesRelations = relations(sources, ({ one, many }) => ({
  company: one(companies, { fields: [sources.companyId], references: [companies.id] }),
  signals: many(signals),
  chunks: many(chunks),
}));

export const signalsRelations = relations(signals, ({ one }) => ({
  company: one(companies, { fields: [signals.companyId], references: [companies.id] }),
  source: one(sources, { fields: [signals.sourceId], references: [sources.id] }),
}));

export const leadsRelations = relations(leads, ({ one, many }) => ({
  campaign: one(campaigns, { fields: [leads.campaignId], references: [campaigns.id] }),
  company: one(companies, { fields: [leads.companyId], references: [companies.id] }),
  drafts: many(emailDrafts),
}));

export const caseStudiesRelations = relations(caseStudies, ({ many }) => ({
  chunks: many(chunks),
}));

export const emailDraftsRelations = relations(emailDrafts, ({ one }) => ({
  lead: one(leads, { fields: [emailDrafts.leadId], references: [leads.id] }),
  caseStudy: one(caseStudies, {
    fields: [emailDrafts.caseStudyId],
    references: [caseStudies.id],
  }),
}));

export const chunksRelations = relations(chunks, ({ one }) => ({
  caseStudy: one(caseStudies, { fields: [chunks.caseStudyId], references: [caseStudies.id] }),
  source: one(sources, { fields: [chunks.sourceId], references: [sources.id] }),
}));

// ---------------------------------------------------------------------------
// Row types
// ---------------------------------------------------------------------------

export type Campaign = typeof campaigns.$inferSelect;
export type NewCampaign = typeof campaigns.$inferInsert;
export type Company = typeof companies.$inferSelect;
export type NewCompany = typeof companies.$inferInsert;
export type Source = typeof sources.$inferSelect;
export type NewSource = typeof sources.$inferInsert;
export type Signal = typeof signals.$inferSelect;
export type NewSignal = typeof signals.$inferInsert;
export type Lead = typeof leads.$inferSelect;
export type NewLead = typeof leads.$inferInsert;
export type CaseStudy = typeof caseStudies.$inferSelect;
export type NewCaseStudy = typeof caseStudies.$inferInsert;
export type Chunk = typeof chunks.$inferSelect;
export type NewChunk = typeof chunks.$inferInsert;
export type ToolCacheEntry = typeof toolCache.$inferSelect;
export type EmailDraft = typeof emailDrafts.$inferSelect;
export type NewEmailDraft = typeof emailDrafts.$inferInsert;
export type Memory = typeof memories.$inferSelect;
export type OutboxMessage = typeof outboxMessages.$inferSelect;
export type NewMemory = typeof memories.$inferInsert;
