-- 監査ログに「どの API トークン経由か」を記録する列を追加する（CLI 仕様 docs/spec-cli.md §7.4。同ファイルは CLI ブランチで追加予定）。
-- actor_id はユーザー ID のまま維持し、actor_type = 'api_token' のときだけこの列が埋まる。
-- FK は張らない（トークンを削除しても履歴を残すため）
ALTER TABLE "audit_logs" ADD COLUMN IF NOT EXISTS "api_token_id" varchar(36);
