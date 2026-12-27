-- 要対応の対象（Credential / Location）と外部の Issue の紐付け（docs/specs/spec-issue-tracker.md §4）
CREATE TABLE IF NOT EXISTS "issue_links" (
  "id" varchar(36) PRIMARY KEY NOT NULL,
  "organization_id" varchar(36) NOT NULL REFERENCES "organizations"("id"),
  "integration_id" varchar(36) NOT NULL REFERENCES "integrations"("id") ON DELETE CASCADE,
  "subject_type" varchar(50) NOT NULL,
  "credential_id" varchar(36) REFERENCES "identity_credentials"("id") ON DELETE SET NULL,
  "location_id" varchar(36) REFERENCES "identity_locations"("id") ON DELETE SET NULL,
  "status" varchar(50) NOT NULL,
  "external_container" varchar(200) NOT NULL,
  "external_id" varchar(100),
  "external_node_id" varchar(100),
  "external_url" varchar(2048),
  "external_assignee" varchar(100),
  "external_updated_at" timestamp with time zone,
  "ended_at" timestamp with time zone,
  "end_reason" varchar(50),
  "last_synced_at" timestamp with time zone,
  "last_error" varchar(2000),
  "created_by" varchar(36) NOT NULL REFERENCES "users"("id"),
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "issue_links_active_credential_unique" ON "issue_links" ("credential_id") WHERE "ended_at" IS NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "issue_links_active_location_unique" ON "issue_links" ("location_id") WHERE "ended_at" IS NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_issue_links_organization" ON "issue_links" ("organization_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_issue_links_integration" ON "issue_links" ("integration_id");
--> statement-breakpoint
-- Issue 用の接続は 1 組織に 1 つ。切断済みの行は接続履歴として残るため除く
CREATE UNIQUE INDEX IF NOT EXISTS "integrations_active_github_issues_unique" ON "integrations" ("organization_id") WHERE "type" = 'github_issues' AND "status" <> 'disconnected';
