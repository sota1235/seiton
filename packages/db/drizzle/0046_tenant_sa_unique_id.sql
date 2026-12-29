-- テナント SA の一意の ID。Anthropic のキーレス接続で使う（docs/specs/spec-anthropic-keyless.md §4）
ALTER TABLE "gcp_tenant_service_accounts" ADD COLUMN IF NOT EXISTS "unique_id" varchar(30);
