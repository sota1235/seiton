-- API トークン（CLI 等が使う Personal Access Token）。値は保存せず、ハッシュと末尾 4 文字のみ持つ
CREATE TABLE IF NOT EXISTS "api_tokens" (
	"id" varchar(36) PRIMARY KEY NOT NULL,
	"organization_id" varchar(36) NOT NULL REFERENCES "organizations"("id"),
	"user_id" varchar(36) NOT NULL REFERENCES "users"("id"),
	"name" varchar(100) NOT NULL,
	"token_hash" varchar(64) NOT NULL,
	"identifier_hint" varchar(50) NOT NULL,
	"scope" varchar(50) NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"last_used_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "api_tokens_token_hash_unique" ON "api_tokens" ("token_hash");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_api_tokens_org_user" ON "api_tokens" ("organization_id", "user_id");
