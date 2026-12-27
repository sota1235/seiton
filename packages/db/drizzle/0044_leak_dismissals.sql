-- 漏洩したキーを「対応不要」にした記録（docs/specs/spec-leak-matching.md §3）
CREATE TABLE IF NOT EXISTS "leak_dismissals" (
  "id" varchar(36) PRIMARY KEY NOT NULL,
  "organization_id" varchar(36) NOT NULL REFERENCES "organizations"("id"),
  "identifier" varchar(50) NOT NULL,
  "reason" varchar(50) NOT NULL,
  "note" varchar(500),
  "dismissed_by" varchar(36) NOT NULL REFERENCES "users"("id"),
  "dismissed_at" timestamp with time zone NOT NULL,
  "covered_until" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "leak_dismissals_key_unique" ON "leak_dismissals" ("organization_id", "identifier");
--> statement-breakpoint
-- リポジトリのホスト。見つかった場所へのリンクと、別のホストにある同名のリポジトリの区別に使う。分からなければ空文字
ALTER TABLE "leak_findings" ADD COLUMN IF NOT EXISTS "repository_host" varchar(253) DEFAULT '' NOT NULL;
--> statement-breakpoint
DROP INDEX IF EXISTS "leak_findings_place_unique";
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "leak_findings_place_unique" ON "leak_findings" ("organization_id", "identifier", "repository_host", "repository", "path_hash");
