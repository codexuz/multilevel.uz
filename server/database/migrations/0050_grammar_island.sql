CREATE TABLE "grammar_games" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"topic_id" uuid NOT NULL,
	"title" text NOT NULL,
	"position" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "grammar_plays" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"topic_id" uuid NOT NULL,
	"game_id" uuid,
	"percent" integer DEFAULT 0 NOT NULL,
	"correct" integer DEFAULT 0 NOT NULL,
	"total" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "grammar_progress" (
	"user_id" uuid NOT NULL,
	"topic_id" uuid NOT NULL,
	"best" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"stars" integer DEFAULT 0 NOT NULL,
	"plays" integer DEFAULT 0 NOT NULL,
	"last_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "grammar_progress_user_id_topic_id_pk" PRIMARY KEY("user_id","topic_id")
);
--> statement-breakpoint
CREATE TABLE "grammar_questions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"game_id" uuid NOT NULL,
	"position" integer DEFAULT 1 NOT NULL,
	"type" text NOT NULL,
	"prompt" text DEFAULT '' NOT NULL,
	"context" text,
	"audio_ref" text,
	"image_ref" text,
	"config" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"accepted_answers" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"explanation" text,
	"points" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "grammar_topics" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"level" text DEFAULT 'A1' NOT NULL,
	"title" text NOT NULL,
	"summary" text,
	"explanation" text,
	"mistakes" text,
	"position" integer DEFAULT 100 NOT NULL,
	"status" text DEFAULT 'DRAFT' NOT NULL,
	"author_id" uuid,
	"reviewed_by_id" uuid,
	"review_note" text,
	"submitted_at" timestamp with time zone,
	"published_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "grammar_topics_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
ALTER TABLE "grammar_games" ADD CONSTRAINT "grammar_games_topic_id_grammar_topics_id_fk" FOREIGN KEY ("topic_id") REFERENCES "public"."grammar_topics"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "grammar_plays" ADD CONSTRAINT "grammar_plays_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "grammar_plays" ADD CONSTRAINT "grammar_plays_topic_id_grammar_topics_id_fk" FOREIGN KEY ("topic_id") REFERENCES "public"."grammar_topics"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "grammar_plays" ADD CONSTRAINT "grammar_plays_game_id_grammar_games_id_fk" FOREIGN KEY ("game_id") REFERENCES "public"."grammar_games"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "grammar_progress" ADD CONSTRAINT "grammar_progress_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "grammar_progress" ADD CONSTRAINT "grammar_progress_topic_id_grammar_topics_id_fk" FOREIGN KEY ("topic_id") REFERENCES "public"."grammar_topics"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "grammar_questions" ADD CONSTRAINT "grammar_questions_game_id_grammar_games_id_fk" FOREIGN KEY ("game_id") REFERENCES "public"."grammar_games"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "grammar_topics" ADD CONSTRAINT "grammar_topics_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "grammar_topics" ADD CONSTRAINT "grammar_topics_reviewed_by_id_users_id_fk" FOREIGN KEY ("reviewed_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "grammar_games_topic_idx" ON "grammar_games" USING btree ("topic_id","position");--> statement-breakpoint
CREATE INDEX "grammar_plays_user_idx" ON "grammar_plays" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "grammar_plays_topic_idx" ON "grammar_plays" USING btree ("topic_id","created_at");--> statement-breakpoint
CREATE INDEX "grammar_progress_user_idx" ON "grammar_progress" USING btree ("user_id","last_at");--> statement-breakpoint
CREATE INDEX "grammar_questions_game_idx" ON "grammar_questions" USING btree ("game_id","position");--> statement-breakpoint
CREATE INDEX "grammar_topics_level_status_idx" ON "grammar_topics" USING btree ("level","status","position");--> statement-breakpoint
CREATE INDEX "grammar_topics_author_idx" ON "grammar_topics" USING btree ("author_id","updated_at");