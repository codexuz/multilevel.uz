ALTER TABLE "course_lessons" ADD COLUMN IF NOT EXISTS "item_type" text DEFAULT 'LESSON' NOT NULL;--> statement-breakpoint
ALTER TABLE "course_lessons" ADD COLUMN IF NOT EXISTS "assignment_config" jsonb;--> statement-breakpoint
ALTER TABLE "lesson_exercises" ADD COLUMN IF NOT EXISTS "question_order" text DEFAULT 'FIXED' NOT NULL;--> statement-breakpoint
ALTER TABLE "lesson_exercises" ADD COLUMN IF NOT EXISTS "max_questions" integer;--> statement-breakpoint
ALTER TABLE "lesson_exercises" ADD COLUMN IF NOT EXISTS "question_layout" text DEFAULT 'FULL_PAGE' NOT NULL;--> statement-breakpoint
ALTER TABLE "lesson_exercises" ADD COLUMN IF NOT EXISTS "allow_check_button" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "lesson_exercises" ADD COLUMN IF NOT EXISTS "answer_showing" text DEFAULT 'AFTER_SUBMIT' NOT NULL;--> statement-breakpoint
UPDATE "lesson_exercises" SET "question_order" = 'RANDOM' WHERE "shuffle_questions" = true AND "question_order" = 'FIXED';--> statement-breakpoint
ALTER TABLE "exercise_attempts" ADD COLUMN IF NOT EXISTS "question_ids" jsonb;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "course_assignment_submissions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"lesson_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"attempt_number" integer DEFAULT 1 NOT NULL,
	"content" text,
	"attachments" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"status" text DEFAULT 'SUBMITTED' NOT NULL,
	"score" integer,
	"passed" boolean DEFAULT false NOT NULL,
	"feedback" text,
	"is_late" boolean DEFAULT false NOT NULL,
	"graded_by_id" uuid,
	"graded_at" timestamp with time zone,
	"submitted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "course_assignment_submissions" ADD CONSTRAINT "course_assignment_submissions_lesson_id_course_lessons_id_fk" FOREIGN KEY ("lesson_id") REFERENCES "public"."course_lessons"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "course_assignment_submissions" ADD CONSTRAINT "course_assignment_submissions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "course_assignment_submissions" ADD CONSTRAINT "course_assignment_submissions_graded_by_id_users_id_fk" FOREIGN KEY ("graded_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "course_assignment_sub_lesson_user_idx" ON "course_assignment_submissions" USING btree ("lesson_id","user_id","attempt_number");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "course_assignment_sub_lesson_status_idx" ON "course_assignment_submissions" USING btree ("lesson_id","status");
