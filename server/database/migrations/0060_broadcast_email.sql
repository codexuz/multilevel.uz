ALTER TABLE "broadcasts" ADD COLUMN "via" text DEFAULT 'TELEGRAM' NOT NULL;--> statement-breakpoint
ALTER TABLE "broadcasts" ADD COLUMN "email_total" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "broadcasts" ADD COLUMN "email_sent" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "broadcasts" ADD COLUMN "email_failed" integer DEFAULT 0 NOT NULL;