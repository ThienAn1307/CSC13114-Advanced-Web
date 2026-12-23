ALTER TABLE "labs" ADD COLUMN "max_model_calls" integer;--> statement-breakpoint
ALTER TABLE "labs" ADD CONSTRAINT "labs_max_model_calls_check" CHECK ("labs"."max_model_calls" between 1 and 1000);