CREATE TABLE "vocab_live_games" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"pin" text NOT NULL,
	"deck_id" uuid NOT NULL,
	"host_id" uuid NOT NULL,
	"mode" text DEFAULT 'CLASSIC' NOT NULL,
	"prompt_type" text DEFAULT 'EN_TO_LOCAL' NOT NULL,
	"status" text DEFAULT 'LOBBY' NOT NULL,
	"config" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"player_count" integer DEFAULT 0 NOT NULL,
	"summary" jsonb,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "vocab_live_games" ADD CONSTRAINT "vocab_live_games_deck_id_vocab_decks_id_fk" FOREIGN KEY ("deck_id") REFERENCES "public"."vocab_decks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vocab_live_games" ADD CONSTRAINT "vocab_live_games_host_id_users_id_fk" FOREIGN KEY ("host_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "vocab_live_games_deck_idx" ON "vocab_live_games" USING btree ("deck_id","created_at");--> statement-breakpoint
CREATE INDEX "vocab_live_games_host_idx" ON "vocab_live_games" USING btree ("host_id","created_at");