-- 招待なしで組織に入れるドメイン。これまでは organizations.domain の 1 つに固定されていた
CREATE TABLE IF NOT EXISTS "organization_allowed_domains" (
  "id" varchar(36) PRIMARY KEY NOT NULL,
  "organization_id" varchar(36) NOT NULL REFERENCES "organizations"("id"),
  "domain" varchar(253) NOT NULL CONSTRAINT "organization_allowed_domains_domain_unique" UNIQUE,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "organization_allowed_domains_organization_id_idx" ON "organization_allowed_domains" ("organization_id");
--> statement-breakpoint
-- 既存の組織は、これまでどおり同じドメインの人が入れるようにする。
-- フリーメール（packages/shared/src/email-domain.ts と同じ一覧）は誰でも入れてしまうため移さない
INSERT INTO "organization_allowed_domains" ("id", "organization_id", "domain")
SELECT gen_random_uuid()::text, "id", lower("domain")
FROM "organizations"
WHERE lower("domain") NOT IN (
  'gmail.com', 'googlemail.com', 'outlook.com', 'outlook.jp', 'hotmail.com', 'hotmail.co.jp',
  'live.com', 'live.jp', 'msn.com', 'yahoo.com', 'yahoo.co.jp', 'ymail.ne.jp', 'icloud.com',
  'me.com', 'mac.com', 'aol.com', 'proton.me', 'protonmail.com', 'gmx.com', 'mail.com', 'zoho.com'
)
ON CONFLICT DO NOTHING;
--> statement-breakpoint
-- 新しいコードは domain を読み書きしない。デプロイ中は旧バージョンが参照するため、列の削除は次のリリースで行う
ALTER TABLE "organizations" ALTER COLUMN "domain" DROP NOT NULL;
