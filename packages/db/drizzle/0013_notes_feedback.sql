-- Notes feature feedback changes:
-- 1. notes から機密性・ローテーション周期を削除（Credential 側で管理する）
-- 2. note_locations を廃止（Location の束ね管理は行わない。Credential 経由で辿れるため）
-- 3. identity_credentials.sensitivity_level を NOT NULL / DEFAULT 'medium' に戻す
--    （ノートからのフォールバックがなくなり「未設定」の意味が消えるため）
-- 4. note_templates を新設（ノート作成時のメモテンプレート）
-- See docs/spec-note.md

ALTER TABLE "notes" DROP COLUMN "sensitivity_level";
--> statement-breakpoint
ALTER TABLE "notes" DROP COLUMN "rotation_period_days";
--> statement-breakpoint

DROP TABLE "note_locations";
--> statement-breakpoint

UPDATE "identity_credentials" SET "sensitivity_level" = 'medium' WHERE "sensitivity_level" IS NULL;
--> statement-breakpoint
ALTER TABLE "identity_credentials" ALTER COLUMN "sensitivity_level" SET DEFAULT 'medium';
--> statement-breakpoint
ALTER TABLE "identity_credentials" ALTER COLUMN "sensitivity_level" SET NOT NULL;
--> statement-breakpoint

CREATE TABLE "note_templates" (
  "id" varchar(36) PRIMARY KEY NOT NULL,
  "organization_id" varchar(36) NOT NULL REFERENCES "organizations"("id"),
  "name" varchar(100) NOT NULL,
  "body" varchar(5000) NOT NULL,
  "created_by" varchar(36) REFERENCES "users"("id"),
  "updated_by" varchar(36) REFERENCES "users"("id"),
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX "idx_note_templates_org" ON "note_templates" ("organization_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "note_templates_org_name_unique" ON "note_templates" ("organization_id", "name");
