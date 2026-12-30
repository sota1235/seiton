-- Location に人が付ける任意の表示名（docs/specs/spec-database.md identity_locations）
ALTER TABLE "identity_locations" ADD COLUMN IF NOT EXISTS "name" varchar(200);
