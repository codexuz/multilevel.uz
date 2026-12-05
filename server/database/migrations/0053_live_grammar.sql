ALTER TABLE "vocab_live_games" ALTER COLUMN "deck_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "vocab_live_games" ADD COLUMN "grammar_topic_id" uuid;--> statement-breakpoint
ALTER TABLE "vocab_live_games" ADD CONSTRAINT "vocab_live_games_grammar_topic_id_grammar_topics_id_fk" FOREIGN KEY ("grammar_topic_id") REFERENCES "public"."grammar_topics"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "vocab_live_games_grammar_idx" ON "vocab_live_games" USING btree ("grammar_topic_id","created_at");