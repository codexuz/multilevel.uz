ALTER TABLE "tests" ADD COLUMN IF NOT EXISTS "pinned_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "tests_pinned_idx" ON "tests" USING btree ("pinned_at");
