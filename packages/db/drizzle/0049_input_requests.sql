-- 未紐付けの Location の情報を、Slack の DM で誰に依頼しているか（docs/specs/spec-slack-app.md §3）
CREATE TABLE IF NOT EXISTS "input_requests" (
  "location_id" varchar(36) PRIMARY KEY NOT NULL REFERENCES "identity_locations"("id") ON DELETE CASCADE,
  "organization_id" varchar(36) NOT NULL REFERENCES "organizations"("id"),
  "requested_by" varchar(36) NOT NULL REFERENCES "users"("id"),
  "requested_to" varchar(36) NOT NULL REFERENCES "users"("id"),
  "status" varchar(50) NOT NULL,
  "requested_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_input_requests_organization" ON "input_requests" ("organization_id");
