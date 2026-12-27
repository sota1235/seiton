-- 期限が近い・過ぎた Credential の通知を送る Slack チャンネルの ID を、組織ごとに持つ。
-- NULL は通知しない
ALTER TABLE "organizations" ADD COLUMN IF NOT EXISTS "slack_notification_channel_id" varchar(50);
