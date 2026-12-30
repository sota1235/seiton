-- 漏洩したキーを Slack に知らせた日時（docs/specs/spec-leak-matching.md §7）
ALTER TABLE "leak_findings" ADD COLUMN IF NOT EXISTS "notified_at" timestamp with time zone;
