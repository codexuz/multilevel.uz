CREATE TABLE "speaking_blocks" (
	"blocker_id" uuid NOT NULL,
	"blocked_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "speaking_blocks_blocker_id_blocked_id_pk" PRIMARY KEY("blocker_id","blocked_id")
);
--> statement-breakpoint
CREATE TABLE "speaking_daily_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"topic_id" uuid,
	"day" date NOT NULL,
	"audio_ref" text NOT NULL,
	"duration_seconds" integer DEFAULT 0 NOT NULL,
	"shared" boolean DEFAULT false NOT NULL,
	"hidden" boolean DEFAULT false NOT NULL,
	"ai" jsonb,
	"ai_status" text DEFAULT 'NONE' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "speaking_daily_feedback" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"entry_id" uuid NOT NULL,
	"reviewer_id" uuid NOT NULL,
	"strength" text NOT NULL,
	"tip" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "speaking_feedback" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"room_id" uuid NOT NULL,
	"reviewer_id" uuid NOT NULL,
	"target_id" uuid NOT NULL,
	"rating" integer NOT NULL,
	"strength" text,
	"tip" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "speaking_matches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_a" uuid NOT NULL,
	"user_b" uuid NOT NULL,
	"status" text DEFAULT 'PROPOSED' NOT NULL,
	"accepted_a" boolean DEFAULT false NOT NULL,
	"accepted_b" boolean DEFAULT false NOT NULL,
	"room_id" uuid,
	"topic" text DEFAULT 'RANDOM' NOT NULL,
	"level" text NOT NULL,
	"duration_minutes" integer DEFAULT 10 NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "speaking_queue" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"level" text NOT NULL,
	"topic" text DEFAULT 'RANDOM' NOT NULL,
	"duration_minutes" integer DEFAULT 10 NOT NULL,
	"similar_level" boolean DEFAULT true NOT NULL,
	"status" text DEFAULT 'WAITING' NOT NULL,
	"match_id" uuid,
	"joined_at" timestamp with time zone DEFAULT now() NOT NULL,
	"seen_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "speaking_reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"reporter_id" uuid NOT NULL,
	"reported_id" uuid NOT NULL,
	"room_id" uuid,
	"entry_id" uuid,
	"reason" text NOT NULL,
	"details" text,
	"status" text DEFAULT 'OPEN' NOT NULL,
	"resolution" text,
	"resolved_by" uuid,
	"resolved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "speaking_room_members" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"room_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"role" text DEFAULT 'MEMBER' NOT NULL,
	"joined_at" timestamp with time zone DEFAULT now() NOT NULL,
	"left_at" timestamp with time zone,
	"active_seconds" integer DEFAULT 0 NOT NULL,
	"removed" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "speaking_rooms" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" text DEFAULT 'ROOM' NOT NULL,
	"creator_id" uuid,
	"title" text NOT NULL,
	"category" text NOT NULL,
	"topic_id" uuid,
	"level" text NOT NULL,
	"max_members" integer DEFAULT 4 NOT NULL,
	"duration_minutes" integer DEFAULT 15 NOT NULL,
	"format" text DEFAULT 'FREE' NOT NULL,
	"turn_seconds" integer DEFAULT 90 NOT NULL,
	"is_private" boolean DEFAULT false NOT NULL,
	"invite_code" text NOT NULL,
	"status" text DEFAULT 'OPEN' NOT NULL,
	"locked" boolean DEFAULT false NOT NULL,
	"state" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"started_at" timestamp with time zone,
	"ends_at" timestamp with time zone,
	"ended_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "speaking_topics" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" text NOT NULL,
	"prompt" text NOT NULL,
	"category" text NOT NULL,
	"level" text DEFAULT 'B1' NOT NULL,
	"follow_ups" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"words" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"image_url" text,
	"daily_on" date,
	"active" boolean DEFAULT true NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "speaking_guidelines_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "speaking_banned_until" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "speaking_blocks" ADD CONSTRAINT "speaking_blocks_blocker_id_users_id_fk" FOREIGN KEY ("blocker_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "speaking_blocks" ADD CONSTRAINT "speaking_blocks_blocked_id_users_id_fk" FOREIGN KEY ("blocked_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "speaking_daily_entries" ADD CONSTRAINT "speaking_daily_entries_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "speaking_daily_entries" ADD CONSTRAINT "speaking_daily_entries_topic_id_speaking_topics_id_fk" FOREIGN KEY ("topic_id") REFERENCES "public"."speaking_topics"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "speaking_daily_feedback" ADD CONSTRAINT "speaking_daily_feedback_entry_id_speaking_daily_entries_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."speaking_daily_entries"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "speaking_daily_feedback" ADD CONSTRAINT "speaking_daily_feedback_reviewer_id_users_id_fk" FOREIGN KEY ("reviewer_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "speaking_feedback" ADD CONSTRAINT "speaking_feedback_room_id_speaking_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."speaking_rooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "speaking_feedback" ADD CONSTRAINT "speaking_feedback_reviewer_id_users_id_fk" FOREIGN KEY ("reviewer_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "speaking_feedback" ADD CONSTRAINT "speaking_feedback_target_id_users_id_fk" FOREIGN KEY ("target_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "speaking_matches" ADD CONSTRAINT "speaking_matches_user_a_users_id_fk" FOREIGN KEY ("user_a") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "speaking_matches" ADD CONSTRAINT "speaking_matches_user_b_users_id_fk" FOREIGN KEY ("user_b") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "speaking_matches" ADD CONSTRAINT "speaking_matches_room_id_speaking_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."speaking_rooms"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "speaking_queue" ADD CONSTRAINT "speaking_queue_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "speaking_reports" ADD CONSTRAINT "speaking_reports_reporter_id_users_id_fk" FOREIGN KEY ("reporter_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "speaking_reports" ADD CONSTRAINT "speaking_reports_reported_id_users_id_fk" FOREIGN KEY ("reported_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "speaking_reports" ADD CONSTRAINT "speaking_reports_room_id_speaking_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."speaking_rooms"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "speaking_reports" ADD CONSTRAINT "speaking_reports_resolved_by_users_id_fk" FOREIGN KEY ("resolved_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "speaking_room_members" ADD CONSTRAINT "speaking_room_members_room_id_speaking_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."speaking_rooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "speaking_room_members" ADD CONSTRAINT "speaking_room_members_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "speaking_rooms" ADD CONSTRAINT "speaking_rooms_creator_id_users_id_fk" FOREIGN KEY ("creator_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "speaking_rooms" ADD CONSTRAINT "speaking_rooms_topic_id_speaking_topics_id_fk" FOREIGN KEY ("topic_id") REFERENCES "public"."speaking_topics"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "speaking_topics" ADD CONSTRAINT "speaking_topics_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "speaking_blocks_blocked_idx" ON "speaking_blocks" USING btree ("blocked_id");--> statement-breakpoint
CREATE UNIQUE INDEX "speaking_daily_entries_user_day_uq" ON "speaking_daily_entries" USING btree ("user_id","day");--> statement-breakpoint
CREATE INDEX "speaking_daily_entries_day_idx" ON "speaking_daily_entries" USING btree ("day","shared");--> statement-breakpoint
CREATE UNIQUE INDEX "speaking_daily_feedback_uq" ON "speaking_daily_feedback" USING btree ("entry_id","reviewer_id");--> statement-breakpoint
CREATE UNIQUE INDEX "speaking_feedback_uq" ON "speaking_feedback" USING btree ("room_id","reviewer_id","target_id");--> statement-breakpoint
CREATE INDEX "speaking_feedback_target_idx" ON "speaking_feedback" USING btree ("target_id");--> statement-breakpoint
CREATE INDEX "speaking_matches_a_idx" ON "speaking_matches" USING btree ("user_a","created_at");--> statement-breakpoint
CREATE INDEX "speaking_matches_b_idx" ON "speaking_matches" USING btree ("user_b","created_at");--> statement-breakpoint
CREATE INDEX "speaking_queue_status_idx" ON "speaking_queue" USING btree ("status","joined_at");--> statement-breakpoint
CREATE INDEX "speaking_reports_status_idx" ON "speaking_reports" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "speaking_reports_reported_idx" ON "speaking_reports" USING btree ("reported_id");--> statement-breakpoint
CREATE UNIQUE INDEX "speaking_room_members_uq" ON "speaking_room_members" USING btree ("room_id","user_id");--> statement-breakpoint
CREATE INDEX "speaking_room_members_user_idx" ON "speaking_room_members" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "speaking_rooms_status_idx" ON "speaking_rooms" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "speaking_rooms_creator_idx" ON "speaking_rooms" USING btree ("creator_id","created_at");--> statement-breakpoint
CREATE INDEX "speaking_topics_cat_level_idx" ON "speaking_topics" USING btree ("category","level");--> statement-breakpoint
CREATE UNIQUE INDEX "speaking_topics_daily_uq" ON "speaking_topics" USING btree ("daily_on") WHERE daily_on is not null;