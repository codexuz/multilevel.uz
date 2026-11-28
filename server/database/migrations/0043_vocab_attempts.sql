CREATE TABLE IF NOT EXISTS "vocab_attempts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"deck_id" uuid NOT NULL,
	"total" integer DEFAULT 0 NOT NULL,
	"correct" integer DEFAULT 0 NOT NULL,
	"wrong" integer DEFAULT 0 NOT NULL,
	"xp_gained" integer DEFAULT 0 NOT NULL,
	"duration_seconds" integer,
	"items" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "vocab_attempts" ADD CONSTRAINT "vocab_attempts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "vocab_attempts" ADD CONSTRAINT "vocab_attempts_deck_id_vocab_decks_id_fk" FOREIGN KEY ("deck_id") REFERENCES "public"."vocab_decks"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "vocab_attempts_deck_user_idx" ON "vocab_attempts" USING btree ("deck_id","user_id","created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "vocab_attempts_user_idx" ON "vocab_attempts" USING btree ("user_id","created_at");
