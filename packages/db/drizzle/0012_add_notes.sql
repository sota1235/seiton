-- Add notes feature: notes / note_credentials / note_locations / note_admins
-- and make identity_credentials.sensitivity_level nullable (NULL = unset)
-- See docs/spec-note.md

-- 1. notes
CREATE TABLE "notes" (
  "id" varchar(36) PRIMARY KEY NOT NULL,
  "organization_id" varchar(36) NOT NULL REFERENCES "organizations"("id"),
  "title" varchar(200) NOT NULL,
  "description" varchar(500),
  "body" varchar(5000),
  "category" varchar(50) NOT NULL DEFAULT 'other',
  "sensitivity_level" varchar(50),
  "owner_team_id" varchar(36) REFERENCES "teams"("id"),
  "rotation_period_days" integer,
  "reference_url" varchar(2048),
  "status" varchar(50) NOT NULL DEFAULT 'active',
  "created_by" varchar(36) REFERENCES "users"("id"),
  "updated_by" varchar(36) REFERENCES "users"("id"),
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX "idx_notes_org" ON "notes" ("organization_id");
--> statement-breakpoint
CREATE INDEX "idx_notes_org_status" ON "notes" ("organization_id", "status");
--> statement-breakpoint
CREATE INDEX "idx_notes_owner_team" ON "notes" ("owner_team_id");
--> statement-breakpoint
-- タイトルの一意性は active なノート間でのみ担保する（アーカイブ後の同名再作成を許可）
CREATE UNIQUE INDEX "notes_org_title_active_unique" ON "notes" ("organization_id", "title") WHERE status = 'active';
--> statement-breakpoint

-- 2. note_credentials
CREATE TABLE "note_credentials" (
  "id" varchar(36) PRIMARY KEY NOT NULL,
  "note_id" varchar(36) NOT NULL REFERENCES "notes"("id") ON DELETE CASCADE,
  "credential_id" varchar(36) NOT NULL REFERENCES "identity_credentials"("id"),
  "created_at" timestamp with time zone NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX "idx_note_credentials_note" ON "note_credentials" ("note_id");
--> statement-breakpoint
CREATE INDEX "idx_note_credentials_credential" ON "note_credentials" ("credential_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "note_credentials_note_credential_unique" ON "note_credentials" ("note_id", "credential_id");
--> statement-breakpoint

-- 3. note_locations
CREATE TABLE "note_locations" (
  "id" varchar(36) PRIMARY KEY NOT NULL,
  "note_id" varchar(36) NOT NULL REFERENCES "notes"("id") ON DELETE CASCADE,
  "location_id" varchar(36) NOT NULL REFERENCES "identity_locations"("id"),
  "created_at" timestamp with time zone NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX "idx_note_locations_note" ON "note_locations" ("note_id");
--> statement-breakpoint
CREATE INDEX "idx_note_locations_location" ON "note_locations" ("location_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "note_locations_note_location_unique" ON "note_locations" ("note_id", "location_id");
--> statement-breakpoint

-- 4. note_admins
CREATE TABLE "note_admins" (
  "id" varchar(36) PRIMARY KEY NOT NULL,
  "note_id" varchar(36) NOT NULL REFERENCES "notes"("id") ON DELETE CASCADE,
  "user_id" varchar(36) NOT NULL REFERENCES "users"("id"),
  "created_at" timestamp with time zone NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX "idx_note_admins_note" ON "note_admins" ("note_id");
--> statement-breakpoint
CREATE INDEX "idx_note_admins_user" ON "note_admins" ("user_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "note_admins_note_user_unique" ON "note_admins" ("note_id", "user_id");
--> statement-breakpoint

-- 5. sensitivity_level: NULL = 未設定（所属ノートの値にフォールバック）
-- 既存データは変更しない（既存の 'medium' は「設定済み」として扱う）
ALTER TABLE "identity_credentials" ALTER COLUMN "sensitivity_level" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "identity_credentials" ALTER COLUMN "sensitivity_level" DROP DEFAULT;
