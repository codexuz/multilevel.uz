ALTER TABLE "speaking_mocks" ADD COLUMN "ai_review_id" uuid;--> statement-breakpoint
ALTER TABLE "speaking_mocks" ADD COLUMN "share_token" text;--> statement-breakpoint
ALTER TABLE "speaking_mocks" ADD COLUMN "share_ai" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "speaking_mocks" ADD CONSTRAINT "speaking_mocks_ai_review_id_ai_reviews_id_fk" FOREIGN KEY ("ai_review_id") REFERENCES "public"."ai_reviews"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "speaking_mocks" ADD CONSTRAINT "speaking_mocks_share_token_unique" UNIQUE("share_token");