CREATE TABLE "dictation_attempts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"dictation_id" uuid NOT NULL,
	"percent" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "dictations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"author_id" uuid NOT NULL,
	"title" text NOT NULL,
	"description" text,
	"level" text DEFAULT 'B1' NOT NULL,
	"category" text,
	"visibility" text DEFAULT 'PRIVATE' NOT NULL,
	"theme" text DEFAULT 'standard' NOT NULL,
	"cover_url" text,
	"mode" text DEFAULT 'FULL' NOT NULL,
	"source" text DEFAULT 'TTS' NOT NULL,
	"media_url" text,
	"youtube_url" text,
	"audio_only" boolean DEFAULT false NOT NULL,
	"tts_lang" text DEFAULT 'en-GB' NOT NULL,
	"max_plays" integer DEFAULT 3 NOT NULL,
	"segments" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"plays_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "dictation_attempts" ADD CONSTRAINT "dictation_attempts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dictation_attempts" ADD CONSTRAINT "dictation_attempts_dictation_id_dictations_id_fk" FOREIGN KEY ("dictation_id") REFERENCES "public"."dictations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dictations" ADD CONSTRAINT "dictations_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "dictation_attempts_user_idx" ON "dictation_attempts" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "dictation_attempts_dictation_idx" ON "dictation_attempts" USING btree ("dictation_id","created_at");--> statement-breakpoint
CREATE INDEX "dictations_author_idx" ON "dictations" USING btree ("author_id","updated_at");--> statement-breakpoint
CREATE INDEX "dictations_visibility_idx" ON "dictations" USING btree ("visibility","updated_at");