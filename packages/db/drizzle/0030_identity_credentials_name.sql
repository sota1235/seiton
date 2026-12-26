-- Credential 一覧で「何の Credential か」を見分けるための任意の表示名
ALTER TABLE "identity_credentials" ADD COLUMN IF NOT EXISTS "name" varchar(200);
--> statement-breakpoint
-- 既存の自動同期 Credential（スキャナ・インテグレーション作成）は、作成時に自動生成していた
-- purpose（例: "AWS IAM Access Key for deploy-user"）を初期名とする。
-- 以後の自動生成は新規作成時のみのため、ここで埋めないと既存行は名前なしのまま残る
UPDATE "identity_credentials"
SET "name" = LEFT("purpose", 200)
WHERE "name" IS NULL
  AND "purpose" IS NOT NULL
  AND "enrichment_source" IN ('scanner', 'integration');
