CREATE TABLE IF NOT EXISTS "substance_admins" (
	"id" text PRIMARY KEY NOT NULL,
	"substance_id" text NOT NULL,
	"user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "location_admins" (
	"id" text PRIMARY KEY NOT NULL,
	"location_id" text NOT NULL,
	"user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "substance_admins" ADD CONSTRAINT "substance_admins_substance_id_identity_substances_id_fk" FOREIGN KEY ("substance_id") REFERENCES "public"."identity_substances"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "substance_admins" ADD CONSTRAINT "substance_admins_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "location_admins" ADD CONSTRAINT "location_admins_location_id_identity_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."identity_locations"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "location_admins" ADD CONSTRAINT "location_admins_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_substance_admins_substance" ON "substance_admins" USING btree ("substance_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_substance_admins_user" ON "substance_admins" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "substance_admins_substance_user_unique" ON "substance_admins" USING btree ("substance_id","user_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_location_admins_location" ON "location_admins" USING btree ("location_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_location_admins_user" ON "location_admins" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "location_admins_location_user_unique" ON "location_admins" USING btree ("location_id","user_id");