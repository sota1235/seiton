-- CLI のブラウザログイン（docs/specs/spec-cli.md §5.6）。1 件のログインを api_tokens の 1 行で表す。
-- 画面で発行する API トークンでは、revoked_reason 以外はすべて NULL
ALTER TABLE "api_tokens" ADD COLUMN IF NOT EXISTS "access_expires_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "api_tokens" ADD COLUMN IF NOT EXISTS "max_expires_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "api_tokens" ADD COLUMN IF NOT EXISTS "refresh_family_hash" varchar(64);
--> statement-breakpoint
ALTER TABLE "api_tokens" ADD COLUMN IF NOT EXISTS "refresh_secret_hash" varchar(64);
--> statement-breakpoint
ALTER TABLE "api_tokens" ADD COLUMN IF NOT EXISTS "previous_refresh_secret_hash" varchar(64);
--> statement-breakpoint
ALTER TABLE "api_tokens" ADD COLUMN IF NOT EXISTS "refresh_salt" varchar(43);
--> statement-breakpoint
ALTER TABLE "api_tokens" ADD COLUMN IF NOT EXISTS "refreshed_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "api_tokens" ADD COLUMN IF NOT EXISTS "revoked_reason" varchar(50);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "api_tokens_refresh_family_hash_unique" ON "api_tokens" ("refresh_family_hash");
