ALTER TABLE "vocab_live_games" ADD COLUMN "group_id" uuid;--> statement-breakpoint
ALTER TABLE "vocab_live_games" ADD COLUMN "state" jsonb;--> statement-breakpoint
ALTER TABLE "vocab_live_games" ADD CONSTRAINT "vocab_live_games_group_id_class_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."class_groups"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "vocab_live_games_group_idx" ON "vocab_live_games" USING btree ("group_id","created_at");--> statement-breakpoint
CREATE INDEX "vocab_live_games_pin_idx" ON "vocab_live_games" USING btree ("pin","status");