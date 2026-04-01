-- 既存データを jsonb に変換
UPDATE "identity_credentials"
SET "permissions" = jsonb_build_object('source', 'scanner', 'summary', "permissions")
WHERE "permissions" IS NOT NULL;

-- カラム型を変更
ALTER TABLE "identity_credentials" ALTER COLUMN "permissions" SET DATA TYPE jsonb USING "permissions"::jsonb;
