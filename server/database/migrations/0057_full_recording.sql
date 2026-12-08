ALTER TABLE "section_items" ADD COLUMN "audio_start" real;--> statement-breakpoint
ALTER TABLE "section_items" ADD COLUMN "audio_end" real;--> statement-breakpoint
ALTER TABLE "section_items" ADD COLUMN "cut_status" text;--> statement-breakpoint
ALTER TABLE "sections" ADD COLUMN "transcript_ref" text;--> statement-breakpoint
ALTER TABLE "sections" ADD COLUMN "transcript_job" jsonb;