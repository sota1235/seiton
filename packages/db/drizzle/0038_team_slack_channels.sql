-- チームの通知チャンネル（1 チームに複数）。期限の通知のうち、そのチームが管理する Credential の分を送る
CREATE TABLE IF NOT EXISTS "team_slack_channels" (
  "id" varchar(36) PRIMARY KEY NOT NULL,
  "team_id" varchar(36) NOT NULL REFERENCES "teams"("id"),
  "channel_id" varchar(50) NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "team_slack_channels_team_channel_unique" ON "team_slack_channels" ("team_id", "channel_id");
