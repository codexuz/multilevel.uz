ALTER TABLE "assignment_pieces" ADD COLUMN "deck_id" uuid;--> statement-breakpoint
ALTER TABLE "assignment_pieces" ADD COLUMN "grammar_topic_id" uuid;--> statement-breakpoint
ALTER TABLE "grammar_topics" ADD COLUMN "visibility" text DEFAULT 'PRIVATE' NOT NULL;--> statement-breakpoint
ALTER TABLE "grammar_topics" ADD COLUMN "theme" text DEFAULT 'standard' NOT NULL;--> statement-breakpoint
ALTER TABLE "grammar_topics" ADD COLUMN "cover_url" text;--> statement-breakpoint
ALTER TABLE "grammar_topics" ADD COLUMN "background_url" text;--> statement-breakpoint
ALTER TABLE "vocab_cards" ADD COLUMN "image_url" text;--> statement-breakpoint
ALTER TABLE "vocab_decks" ADD COLUMN "background_url" text;--> statement-breakpoint
ALTER TABLE "assignment_pieces" ADD CONSTRAINT "assignment_pieces_deck_id_vocab_decks_id_fk" FOREIGN KEY ("deck_id") REFERENCES "public"."vocab_decks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assignment_pieces" ADD CONSTRAINT "assignment_pieces_grammar_topic_id_grammar_topics_id_fk" FOREIGN KEY ("grammar_topic_id") REFERENCES "public"."grammar_topics"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "assignment_pieces_deck_idx" ON "assignment_pieces" USING btree ("deck_id");--> statement-breakpoint
CREATE INDEX "assignment_pieces_grammar_idx" ON "assignment_pieces" USING btree ("grammar_topic_id");--> statement-breakpoint
CREATE INDEX "grammar_topics_visibility_idx" ON "grammar_topics" USING btree ("visibility","updated_at");--> statement-breakpoint
-- Topics already on the Grammar Island stay where everyone can see them.
UPDATE "grammar_topics" SET "visibility" = 'PUBLIC' WHERE "status" = 'PUBLISHED';--> statement-breakpoint
-- Each deck set to a class becomes that class's homework (a DECK piece), dated when it was set, so
-- the rounds played since then count; no one is notified again.
CREATE TEMP TABLE "_deck_links" AS
  SELECT gen_random_uuid() AS "assignment_id", dg."deck_id", dg."group_id", dg."created_at" AS "assigned_at", d."teacher_id"
  FROM "vocab_deck_groups" dg JOIN "vocab_decks" d ON d."id" = dg."deck_id";--> statement-breakpoint
INSERT INTO "assignments" ("id", "group_id", "created_by_id", "created_at")
  SELECT "assignment_id", "group_id", "teacher_id", "assigned_at" FROM "_deck_links";--> statement-breakpoint
INSERT INTO "assignment_pieces" ("assignment_id", "position", "kind", "deck_id")
  SELECT "assignment_id", 1, 'DECK', "deck_id" FROM "_deck_links";--> statement-breakpoint
DROP TABLE "_deck_links";
