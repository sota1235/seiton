-- 期限が近い・過ぎた Credential を、その管理者に Slack の DM で送るか（docs/specs/spec-slack-app.md §7）
ALTER TABLE "organizations" ADD COLUMN IF NOT EXISTS "deadline_dm_enabled" boolean DEFAULT false NOT NULL;
