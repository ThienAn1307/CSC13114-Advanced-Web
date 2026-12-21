ALTER TABLE "check_jobs" ADD COLUMN "trace_parent" text;--> statement-breakpoint
ALTER TABLE "submissions" ADD COLUMN "trace_parent" text;