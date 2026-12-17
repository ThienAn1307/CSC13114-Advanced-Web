CREATE TABLE "appeal_events" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "appeal_events_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"appeal_id" uuid NOT NULL,
	"action" text NOT NULL,
	"ta_id" uuid NOT NULL,
	"reason" text NOT NULL,
	"previous_mark" integer,
	"new_mark" integer,
	"recorded_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "appeal_events_action" CHECK ("appeal_events"."action" in ('accepted','rejected','reopened')),
	CONSTRAINT "appeal_events_reason" CHECK ("appeal_events"."reason" ~ '[^[:space:]]')
);
--> statement-breakpoint
CREATE TABLE "appeals" (
	"id" uuid PRIMARY KEY NOT NULL,
	"proposal_id" uuid NOT NULL,
	"student_id" uuid NOT NULL,
	"reason" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"decided_by" uuid,
	"decided_at" timestamp (3) with time zone,
	"decision_reason" text,
	"previous_mark" integer,
	"new_mark" integer,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "appeals_proposal_id_unique" UNIQUE("proposal_id"),
	CONSTRAINT "appeals_reason" CHECK (length(trim("appeals"."reason")) > 0 and "appeals"."reason" ~ '[^[:space:]]'),
	CONSTRAINT "appeals_status" CHECK ("appeals"."status" in ('pending','accepted','rejected')),
	CONSTRAINT "appeals_resolution" CHECK (case when "appeals"."status" = 'pending'
      then "appeals"."decided_by" is null and "appeals"."decided_at" is null and "appeals"."decision_reason" is null
      else "appeals"."decided_by" is not null and "appeals"."decided_at" is not null
           and "appeals"."decision_reason" is not null and "appeals"."decision_reason" ~ '[^[:space:]]' end),
	CONSTRAINT "appeals_marks" CHECK (case when "appeals"."status" = 'accepted'
      then "appeals"."previous_mark" is not null and "appeals"."new_mark" is not null
           and "appeals"."previous_mark" between 0 and 1000 and "appeals"."new_mark" between "appeals"."previous_mark" and 1000
      else "appeals"."previous_mark" is null and "appeals"."new_mark" is null end)
);
--> statement-breakpoint
ALTER TABLE "review_decision_events" ADD COLUMN "reason" text;--> statement-breakpoint
ALTER TABLE "appeal_events" ADD CONSTRAINT "appeal_events_appeal_id_appeals_id_fk" FOREIGN KEY ("appeal_id") REFERENCES "public"."appeals"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "appeal_events" ADD CONSTRAINT "appeal_events_ta_id_users_id_fk" FOREIGN KEY ("ta_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "appeals" ADD CONSTRAINT "appeals_proposal_id_review_proposals_id_fk" FOREIGN KEY ("proposal_id") REFERENCES "public"."review_proposals"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "appeals" ADD CONSTRAINT "appeals_student_id_users_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "appeals" ADD CONSTRAINT "appeals_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "appeal_events_history" ON "appeal_events" USING btree ("appeal_id","id");