-- Google Cloud キーレス連携（impersonation）のテナント専用サービスアカウント台帳
-- （docs/spec-gcp-keyless.md 案 B）。
--
-- 「どの組織がどの SA を使ってよいか」の唯一の情報源であり、confused deputy 対策の実体。
-- 組織ごとに 1 行（organization_id の UNIQUE）に制限することで、他テナントの SA を
-- 自分の接続に紐付けることが構造的にできないようにする。
-- SA は接続単位ではなく組織単位で共有する（SA はプロジェクトあたり既定 100 個のため）。

CREATE TABLE "gcp_tenant_service_accounts" (
  "id" varchar(36) PRIMARY KEY NOT NULL,
  "organization_id" varchar(36) NOT NULL,
  "agents_project_id" varchar(30) NOT NULL,
  "account_id" varchar(30) NOT NULL,
  "email" varchar(254) NOT NULL,
  "status" varchar(50) DEFAULT 'active' NOT NULL,
  "disabled_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "gcp_tenant_service_accounts" ADD CONSTRAINT "gcp_tenant_service_accounts_organization_id_organizations_id_fk"
  FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "gcp_tenant_service_accounts_organization_unique"
  ON "gcp_tenant_service_accounts" USING btree ("organization_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "gcp_tenant_service_accounts_email_unique"
  ON "gcp_tenant_service_accounts" USING btree ("email");
