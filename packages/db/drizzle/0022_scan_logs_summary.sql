-- スキャン結果のリソース種別ごとの内訳（docs/spec-scan-logs.md）。
-- 例: [{"resource":"gcp_secrets","found":12,"created":1,"updated":11,"deleted":0},
--      {"resource":"gcp_service_account_keys","found":5,"credentialsCreated":2}]
-- NULL は記録開始前の旧データ。

ALTER TABLE "scan_logs" ADD COLUMN "summary" jsonb;
