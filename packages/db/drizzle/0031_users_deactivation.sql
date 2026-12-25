-- ユーザーの無効化（退職者などのアクセスを止める）。
-- deactivated_at: NULL は有効、値があれば無効化した時刻。行を削除せずに残すのは、
-- 監査ログ・Credential の管理者などの参照を保つため
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "deactivated_at" timestamp with time zone;
--> statement-breakpoint
-- session_version: セッションの世代。無効化のたびに進め、それより前に発行したセッションを無効にする
--（有効化しても、無効化より前のセッションは使えるようにならない）
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "session_version" integer DEFAULT 0 NOT NULL;
