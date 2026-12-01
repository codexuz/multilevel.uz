CREATE TABLE "task_submissions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"piece_id" uuid NOT NULL,
	"task_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"attempt_number" integer DEFAULT 1 NOT NULL,
	"text" text,
	"recordings" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"files" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"status" text DEFAULT 'SUBMITTED' NOT NULL,
	"ai" jsonb,
	"ai_percent" integer,
	"teacher_percent" integer,
	"teacher_comment" text,
	"marked_by_id" uuid,
	"marked_at" timestamp with time zone,
	"final_percent" integer,
	"late" boolean DEFAULT false NOT NULL,
	"submitted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "teacher_tasks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"teacher_id" uuid NOT NULL,
	"exam" text,
	"title" text NOT NULL,
	"instructions" text,
	"attachments" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"response" jsonb NOT NULL,
	"marking" jsonb NOT NULL,
	"archived" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "assignment_pieces" ALTER COLUMN "test_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "assignment_pieces" ALTER COLUMN "skill" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "assignments" ALTER COLUMN "test_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "assignments" ALTER COLUMN "skill" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "assignment_pieces" ADD COLUMN "kind" text DEFAULT 'TEST' NOT NULL;--> statement-breakpoint
ALTER TABLE "assignment_pieces" ADD COLUMN "task_id" uuid;--> statement-breakpoint
ALTER TABLE "assignment_pieces" ADD COLUMN "exercise_id" uuid;--> statement-breakpoint
ALTER TABLE "task_submissions" ADD CONSTRAINT "task_submissions_piece_id_assignment_pieces_id_fk" FOREIGN KEY ("piece_id") REFERENCES "public"."assignment_pieces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_submissions" ADD CONSTRAINT "task_submissions_task_id_teacher_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."teacher_tasks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_submissions" ADD CONSTRAINT "task_submissions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_submissions" ADD CONSTRAINT "task_submissions_marked_by_id_users_id_fk" FOREIGN KEY ("marked_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "teacher_tasks" ADD CONSTRAINT "teacher_tasks_teacher_id_users_id_fk" FOREIGN KEY ("teacher_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "task_submissions_piece_user_idx" ON "task_submissions" USING btree ("piece_id","user_id","submitted_at");--> statement-breakpoint
CREATE INDEX "task_submissions_task_idx" ON "task_submissions" USING btree ("task_id");--> statement-breakpoint
CREATE INDEX "task_submissions_status_idx" ON "task_submissions" USING btree ("status","submitted_at");--> statement-breakpoint
CREATE INDEX "teacher_tasks_teacher_idx" ON "teacher_tasks" USING btree ("teacher_id","updated_at");--> statement-breakpoint
ALTER TABLE "assignment_pieces" ADD CONSTRAINT "assignment_pieces_task_id_teacher_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."teacher_tasks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assignment_pieces" ADD CONSTRAINT "assignment_pieces_exercise_id_lesson_exercises_id_fk" FOREIGN KEY ("exercise_id") REFERENCES "public"."lesson_exercises"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "assignment_pieces_task_idx" ON "assignment_pieces" USING btree ("task_id");--> statement-breakpoint
CREATE INDEX "assignment_pieces_exercise_idx" ON "assignment_pieces" USING btree ("exercise_id");