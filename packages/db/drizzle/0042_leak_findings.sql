-- シークレットスキャナが見つけた、漏洩したキーの場所（docs/specs/spec-leak-matching.md §3）
CREATE TABLE IF NOT EXISTS "leak_findings" (
  "id" varchar(36) PRIMARY KEY NOT NULL,
  "organization_id" varchar(36) NOT NULL REFERENCES "organizations"("id"),
  "key_kind" varchar(50) NOT NULL,
  "identifier" varchar(50) NOT NULL,
  "repository" varchar(200) NOT NULL,
  "path" varchar(2048) NOT NULL,
  "path_hash" varchar(64) NOT NULL,
  "line" integer NOT NULL,
  "commit_sha" varchar(64) NOT NULL,
  "source" varchar(50) NOT NULL,
  "first_detected_at" timestamp with time zone NOT NULL,
  "last_detected_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "leak_findings_place_unique" ON "leak_findings" ("organization_id", "identifier", "repository", "path_hash");
