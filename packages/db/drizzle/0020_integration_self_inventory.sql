-- インテグレーション認証情報のセルフインベントリ（自動管理）。
-- spec-integration-credential-self-management.md 参照。
--
-- managed_integration_id: セットされている場合、その行は当該インテグレーションの
-- 認証情報を表すシステム管理レコード。接続中はライフサイクル操作をロックする。
-- 既存インテグレーションへのバックフィルは SQL では行わず、credentials DB を
-- 復号できるスクリプト（jobs/migration の backfill-managed-inventory）で実行する。

ALTER TABLE "identity_credentials" ADD COLUMN "managed_integration_id" varchar(36);
--> statement-breakpoint
ALTER TABLE "identity_credentials" ADD CONSTRAINT "identity_credentials_managed_integration_id_integrations_id_fk"
  FOREIGN KEY ("managed_integration_id") REFERENCES "public"."integrations"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "identity_credentials_managed_integration_unique"
  ON "identity_credentials" USING btree ("managed_integration_id");
--> statement-breakpoint
ALTER TABLE "identity_locations" ADD COLUMN "managed_integration_id" varchar(36);
--> statement-breakpoint
ALTER TABLE "identity_locations" ADD CONSTRAINT "identity_locations_managed_integration_id_integrations_id_fk"
  FOREIGN KEY ("managed_integration_id") REFERENCES "public"."integrations"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "identity_locations_managed_integration_unique"
  ON "identity_locations" USING btree ("managed_integration_id");
--> statement-breakpoint
-- 手動 Location の一意性判定にシステム管理レコードを含めない
-- （管理 Location も integration_id IS NULL のため条件を追加して張り替える）
DROP INDEX "identity_locations_manual_service_identifier_unique";
--> statement-breakpoint
CREATE UNIQUE INDEX "identity_locations_manual_service_identifier_unique"
  ON "identity_locations" USING btree ("organization_id", "service_id", "identifier")
  WHERE integration_id IS NULL AND deleted_at IS NULL AND managed_integration_id IS NULL;
--> statement-breakpoint
-- システムノートの機械可読キー。自動生成ノートの同一性はタイトルではなくこのキーで判定する
ALTER TABLE "notes" ADD COLUMN "system_key" varchar(50);
--> statement-breakpoint
CREATE UNIQUE INDEX "notes_org_system_key_unique"
  ON "notes" USING btree ("organization_id", "system_key")
  WHERE system_key IS NOT NULL;
