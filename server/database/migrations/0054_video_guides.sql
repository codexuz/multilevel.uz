CREATE TABLE "video_guides" (
	"page" text PRIMARY KEY NOT NULL,
	"url" text NOT NULL,
	"title" text,
	"updated_by_id" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "video_guides" ADD CONSTRAINT "video_guides_updated_by_id_users_id_fk" FOREIGN KEY ("updated_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;