-- 発行元が決めた有効期限を記録する列を追加する。
-- 期限が近い・切れた Credential を要対応として出すために使う。既存の行は次のスキャンで埋まる
ALTER TABLE "identity_credentials" ADD COLUMN IF NOT EXISTS "issuer_expires_at" timestamp with time zone;
