-- CLI のブラウザログインで使う一度きりのコード。コードはハッシュのみ持つ
CREATE TABLE IF NOT EXISTS "cli_auth_codes" (
	"id" varchar(36) PRIMARY KEY NOT NULL,
	"organization_id" varchar(36) NOT NULL REFERENCES "organizations"("id"),
	"user_id" varchar(36) NOT NULL REFERENCES "users"("id"),
	"code_hash" varchar(64) NOT NULL,
	"code_challenge" varchar(43) NOT NULL,
	"token_name" varchar(100) NOT NULL,
	"token_scope" varchar(50) NOT NULL,
	"token_expires_in_days" integer NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"consumed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "cli_auth_codes_code_hash_unique" ON "cli_auth_codes" ("code_hash");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_cli_auth_codes_org_user" ON "cli_auth_codes" ("organization_id", "user_id");
