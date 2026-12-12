ALTER TABLE "success_stories" ALTER COLUMN "before" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "success_stories" ADD COLUMN "avatar_url" text;