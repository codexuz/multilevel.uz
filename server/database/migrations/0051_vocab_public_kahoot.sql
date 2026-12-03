ALTER TABLE "vocab_decks" ADD COLUMN "visibility" text DEFAULT 'PRIVATE' NOT NULL;--> statement-breakpoint
ALTER TABLE "vocab_decks" ADD COLUMN "theme" text DEFAULT 'standard' NOT NULL;--> statement-breakpoint
ALTER TABLE "vocab_decks" ADD COLUMN "cover_url" text;--> statement-breakpoint
ALTER TABLE "vocab_decks" ADD COLUMN "plays_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE INDEX "vocab_decks_visibility_idx" ON "vocab_decks" USING btree ("visibility","updated_at");