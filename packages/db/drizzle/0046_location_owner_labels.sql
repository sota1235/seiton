-- 接続先のラベルから決めた、Location のオーナーチームと管理者（docs/adr/031-owners-from-labels.md）
ALTER TABLE "identity_locations" ADD COLUMN IF NOT EXISTS "owner_team_id" varchar(36) REFERENCES "teams"("id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_identity_locations_owner_team" ON "identity_locations" ("owner_team_id");
--> statement-breakpoint
-- 既存の管理者はすべて人が追加したもの
ALTER TABLE "location_admins" ADD COLUMN IF NOT EXISTS "source" varchar(50) DEFAULT 'manual' NOT NULL;
