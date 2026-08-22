-- スキャン実行ログの閲覧機能（docs/spec-scan-logs.md）。
--
-- trigger / triggered_by: 誰がどう起動したか（'manual' + user / 'scheduled'）。
--   NULL は記録開始前の旧データ。
-- scan_log_entries: スキャン中の警告・エラー・主要イベントの明細。
--   親の scan_logs 削除（90 日保持の掃除）に追随するよう ON DELETE CASCADE。

ALTER TABLE "scan_logs" ADD COLUMN "trigger" varchar(50);
--> statement-breakpoint
ALTER TABLE "scan_logs" ADD COLUMN "triggered_by" varchar(36);
--> statement-breakpoint
ALTER TABLE "scan_logs" ADD CONSTRAINT "scan_logs_triggered_by_users_id_fk"
  FOREIGN KEY ("triggered_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "idx_scan_logs_org_integration_started"
  ON "scan_logs" USING btree ("organization_id", "integration_id", "started_at" DESC, "id" DESC);
--> statement-breakpoint
CREATE TABLE "scan_log_entries" (
  "id" varchar(36) PRIMARY KEY NOT NULL,
  "organization_id" varchar(36) NOT NULL,
  "scan_log_id" varchar(36) NOT NULL,
  "sequence" integer NOT NULL,
  "level" varchar(50) NOT NULL,
  "message" varchar(2000) NOT NULL,
  "context" jsonb,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "scan_log_entries" ADD CONSTRAINT "scan_log_entries_organization_id_organizations_id_fk"
  FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "scan_log_entries" ADD CONSTRAINT "scan_log_entries_scan_log_id_scan_logs_id_fk"
  FOREIGN KEY ("scan_log_id") REFERENCES "public"."scan_logs"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "idx_scan_log_entries_log" ON "scan_log_entries" USING btree ("scan_log_id", "sequence");
