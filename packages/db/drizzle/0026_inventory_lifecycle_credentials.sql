-- Credential のライフサイクル・ステータス管理（docs/spec-inventory-lifecycle.md）
--
-- status を active / archived の 2 値に統一する。従来の revoked は archived に移行し、
-- 「発行元での事実」は新設の issuer_* 列（スキャナ専用）へ分離する。
UPDATE "identity_credentials" SET "status" = 'archived' WHERE "status" = 'revoked';
--> statement-breakpoint
-- この行を同期しているインテグレーション。NULL = 手動管理（発行元同期の対象外）
ALTER TABLE "identity_credentials" ADD COLUMN "source_integration_id" varchar(36);
--> statement-breakpoint
ALTER TABLE "identity_credentials" ADD CONSTRAINT "identity_credentials_source_integration_id_integrations_id_fk" FOREIGN KEY ("source_integration_id") REFERENCES "integrations"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
-- 発行元が返した状態をそのまま保持する（例: Anthropic の active / inactive / expired / archived）。
-- マッピングで潰さない。書き手はスキャナのみ
ALTER TABLE "identity_credentials" ADD COLUMN "issuer_status" varchar(50);
--> statement-breakpoint
-- 発行元でのキー ID（例: apikey_01...）。スキャン結果との突合キー
ALTER TABLE "identity_credentials" ADD COLUMN "issuer_credential_id" varchar(100);
--> statement-breakpoint
-- 正常なスキャンで発行元の一覧から消えていた最初の時刻。再検出でクリアする。
-- セット時も issuer_status は消さず最後の既知値を保持する（消失 ≠ 失効）
ALTER TABLE "identity_credentials" ADD COLUMN "issuer_missing_since" timestamp with time zone;
--> statement-breakpoint
-- 発行元の情報を最後に正常取得できた時刻
ALTER TABLE "identity_credentials" ADD COLUMN "issuer_synced_at" timestamp with time zone;
--> statement-breakpoint
-- 人間による廃止予定の宣言（当面は 'revoke' のみ）。書き手は人間のみ
ALTER TABLE "identity_credentials" ADD COLUMN "planned_action" varchar(50);
--> statement-breakpoint
CREATE INDEX "idx_identity_credentials_source_integration" ON "identity_credentials" ("source_integration_id");
