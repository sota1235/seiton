-- Chrome 拡張による SaaS credential 半自動同期の外部 ID マッピングテーブル。
-- (organization, service, source, external_id) → identity_credentials を対応付け、
-- 再同期の冪等性（重複 credential の作成防止）を担保する。
-- マージ前のブランチを（0030 や 0039 として）デプロイした環境では既に存在しうるため IF NOT EXISTS を付ける。
CREATE TABLE IF NOT EXISTS "credential_sync_records" (
  "id" varchar(36) PRIMARY KEY,
  "organization_id" varchar(36) NOT NULL REFERENCES "organizations"("id"),
  "service_id" varchar(36) NOT NULL REFERENCES "services"("id"),
  "credential_id" varchar(36) NOT NULL REFERENCES "identity_credentials"("id") ON DELETE CASCADE,
  "source" varchar(50) NOT NULL,
  "external_id" varchar(200) NOT NULL,
  "display_name" varchar(200),
  "adapter_version" integer NOT NULL,
  "last_seen_at" timestamp with time zone NOT NULL,
  "disappeared_at" timestamp with time zone,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uq_credential_sync_records_external"
  ON "credential_sync_records" ("organization_id", "service_id", "source", "external_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_credential_sync_records_credential"
  ON "credential_sync_records" ("credential_id");
