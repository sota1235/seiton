-- owner_team_name が設定されているが owner_team_id が NULL のレコードについて、
-- teams テーブルから名前一致で ID を補完する
UPDATE "identity_substances" s
SET "owner_team_id" = t."id"
FROM "teams" t
WHERE s."owner_team_name" = t."name"
  AND s."organization_id" = t."organization_id"
  AND s."owner_team_id" IS NULL
  AND s."owner_team_name" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "identity_substances" DROP COLUMN IF EXISTS "owner_team_name";