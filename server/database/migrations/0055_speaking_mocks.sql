CREATE TABLE "speaking_mock_responses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"mock_id" uuid NOT NULL,
	"part_id" uuid NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"audio_ref" text NOT NULL,
	"duration_seconds" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "speaking_mocks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"teacher_id" uuid NOT NULL,
	"test_id" uuid,
	"test_title" text NOT NULL,
	"candidate_name" text NOT NULL,
	"status" text DEFAULT 'IN_PROGRESS' NOT NULL,
	"score" integer,
	"feedback" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"graded_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "speaking_mock_responses" ADD CONSTRAINT "speaking_mock_responses_mock_id_speaking_mocks_id_fk" FOREIGN KEY ("mock_id") REFERENCES "public"."speaking_mocks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "speaking_mock_responses" ADD CONSTRAINT "speaking_mock_responses_part_id_speaking_parts_id_fk" FOREIGN KEY ("part_id") REFERENCES "public"."speaking_parts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "speaking_mocks" ADD CONSTRAINT "speaking_mocks_teacher_id_users_id_fk" FOREIGN KEY ("teacher_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "speaking_mocks" ADD CONSTRAINT "speaking_mocks_test_id_tests_id_fk" FOREIGN KEY ("test_id") REFERENCES "public"."tests"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "speaking_mock_responses_turn_uq" ON "speaking_mock_responses" USING btree ("mock_id","part_id","position");--> statement-breakpoint
CREATE INDEX "speaking_mocks_teacher_idx" ON "speaking_mocks" USING btree ("teacher_id","created_at");