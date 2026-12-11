CREATE TABLE "guide_videos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" text,
	"url" text NOT NULL,
	"pages" text[] DEFAULT '{}' NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"updated_by_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
-- The guides set before, one for each of four student pages, carry over to the same page.
INSERT INTO "guide_videos" ("title", "url", "pages", "updated_by_id", "created_at", "updated_at")
SELECT "title", "url", ARRAY['student:/' || "page"], "updated_by_id", "updated_at", "updated_at" FROM "video_guides";--> statement-breakpoint
DROP TABLE "video_guides" CASCADE;--> statement-breakpoint
ALTER TABLE "guide_videos" ADD CONSTRAINT "guide_videos_updated_by_id_users_id_fk" FOREIGN KEY ("updated_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;