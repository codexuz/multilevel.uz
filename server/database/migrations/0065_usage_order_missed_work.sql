CREATE TABLE "usage_daily" (
	"user_id" uuid NOT NULL,
	"day" date NOT NULL,
	"path" text NOT NULL,
	"seconds" integer DEFAULT 0 NOT NULL,
	"views" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "usage_daily_user_id_day_path_pk" PRIMARY KEY("user_id","day","path")
);
--> statement-breakpoint
ALTER TABLE "assignments" ADD COLUMN "missed_reported_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "tests" ADD COLUMN "sort_order" integer;--> statement-breakpoint
ALTER TABLE "usage_daily" ADD CONSTRAINT "usage_daily_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "usage_daily_day_idx" ON "usage_daily" USING btree ("day");--> statement-breakpoint
UPDATE "assignments" SET "missed_reported_at" = now() WHERE "due_at" < now() OR ("due_at" IS NULL AND "created_at" < now() - interval '7 days');
