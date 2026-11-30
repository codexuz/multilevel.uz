CREATE TABLE "assignment_pieces" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"assignment_id" uuid NOT NULL,
	"position" integer DEFAULT 1 NOT NULL,
	"test_id" uuid NOT NULL,
	"skill" text NOT NULL,
	"part_number" integer
);
--> statement-breakpoint
ALTER TABLE "assignment_pieces" ADD CONSTRAINT "assignment_pieces_assignment_id_assignments_id_fk" FOREIGN KEY ("assignment_id") REFERENCES "public"."assignments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assignment_pieces" ADD CONSTRAINT "assignment_pieces_test_id_tests_id_fk" FOREIGN KEY ("test_id") REFERENCES "public"."tests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "assignment_pieces_assignment_idx" ON "assignment_pieces" USING btree ("assignment_id","position");--> statement-breakpoint
CREATE INDEX "assignment_pieces_test_idx" ON "assignment_pieces" USING btree ("test_id");--> statement-breakpoint
-- Every existing assignment becomes its first (and only) piece.
INSERT INTO "assignment_pieces" ("assignment_id", "position", "test_id", "skill", "part_number") SELECT "id", 1, "test_id", "skill", "part_number" FROM "assignments";
