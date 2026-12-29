-- 組織から外したユーザー。操作の履歴に名前を残すため、行は消さずに日時を入れる
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "removed_at" timestamp with time zone;
--> statement-breakpoint
-- 外した人を招待し直したときは別のユーザーとして作るため、メールアドレスは在籍中の人の間だけで一意にする
ALTER TABLE "users" DROP CONSTRAINT IF EXISTS "users_email_unique";
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "users_active_email_unique" ON "users" ("email") WHERE "removed_at" IS NULL;
