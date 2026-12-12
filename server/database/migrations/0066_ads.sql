CREATE TABLE "ad_daily" (
	"ad_id" uuid NOT NULL,
	"day" date NOT NULL,
	"placement" text NOT NULL,
	"views" integer DEFAULT 0 NOT NULL,
	"clicks" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "ad_daily_ad_id_day_placement_pk" PRIMARY KEY("ad_id","day","placement")
);
--> statement-breakpoint
CREATE TABLE "ad_viewers" (
	"ad_id" uuid NOT NULL,
	"viewer" text NOT NULL,
	"day" date NOT NULL,
	"views" integer DEFAULT 0 NOT NULL,
	"clicks" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "ad_viewers_ad_id_viewer_day_pk" PRIMARY KEY("ad_id","viewer","day")
);
--> statement-breakpoint
CREATE TABLE "ads" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" text DEFAULT 'SPONSOR' NOT NULL,
	"advertiser" text,
	"title" text NOT NULL,
	"body" text,
	"image_url" text,
	"link_url" text NOT NULL,
	"cta_label" text,
	"placements" text[] DEFAULT '{}' NOT NULL,
	"audiences" text[] DEFAULT '{}' NOT NULL,
	"exams" text[] DEFAULT '{}' NOT NULL,
	"locales" text[] DEFAULT '{}' NOT NULL,
	"buyers" text DEFAULT 'ALL' NOT NULL,
	"starts_at" timestamp with time zone,
	"ends_at" timestamp with time zone,
	"active" boolean DEFAULT true NOT NULL,
	"priority" integer DEFAULT 0 NOT NULL,
	"daily_cap" integer DEFAULT 3 NOT NULL,
	"created_by_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ad_daily" ADD CONSTRAINT "ad_daily_ad_id_ads_id_fk" FOREIGN KEY ("ad_id") REFERENCES "public"."ads"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ad_viewers" ADD CONSTRAINT "ad_viewers_ad_id_ads_id_fk" FOREIGN KEY ("ad_id") REFERENCES "public"."ads"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ads" ADD CONSTRAINT "ads_created_by_id_users_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ad_viewers_day_idx" ON "ad_viewers" USING btree ("day");--> statement-breakpoint
CREATE INDEX "ads_active_idx" ON "ads" USING btree ("active");