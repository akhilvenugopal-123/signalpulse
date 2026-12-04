ALTER TYPE "public"."lead_status" ADD VALUE 'contacted';--> statement-breakpoint
CREATE TABLE "memories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"seller_id" text NOT NULL,
	"kind" text DEFAULT 'preference' NOT NULL,
	"content" text NOT NULL,
	"source" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "campaigns" ADD COLUMN "thread_id" text;--> statement-breakpoint
ALTER TABLE "email_drafts" ADD COLUMN "recipient" jsonb;--> statement-breakpoint
ALTER TABLE "email_drafts" ADD COLUMN "decision" jsonb;--> statement-breakpoint
ALTER TABLE "email_drafts" ADD COLUMN "sent_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "email_drafts" ADD COLUMN "message_id" text;--> statement-breakpoint
CREATE INDEX "memories_seller_kind_idx" ON "memories" USING btree ("seller_id","kind","created_at");--> statement-breakpoint
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_thread_id_unique" UNIQUE("thread_id");