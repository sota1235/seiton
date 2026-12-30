-- 作成する Issue の設定を、対象のオーナーチームごとに決める表（docs/specs/spec-issue-tracker.md §4）
CREATE TABLE IF NOT EXISTS "issue_rules" (
  "id" varchar(36) PRIMARY KEY NOT NULL,
  "organization_id" varchar(36) NOT NULL REFERENCES "organizations"("id"),
  "integration_type" varchar(50) NOT NULL,
  "owner_team_id" varchar(36) REFERENCES "teams"("id") ON DELETE CASCADE,
  "labels" varchar(255)[] NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "issue_rules_team_unique" ON "issue_rules" ("organization_id", "integration_type", "owner_team_id");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "issue_rules_default_unique" ON "issue_rules" ("organization_id", "integration_type") WHERE "owner_team_id" IS NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_issue_rules_owner_team" ON "issue_rules" ("owner_team_id");
