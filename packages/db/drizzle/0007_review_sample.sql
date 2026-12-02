ALTER TABLE "labs" ADD COLUMN "published_at" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "review_proposals" ADD COLUMN "sampled" boolean DEFAULT false NOT NULL;