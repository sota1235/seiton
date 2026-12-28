-- キーの入れ替え元。古いキーから情報を引き継いだ新しいキーに入る（docs/adr/033-credential-replacement.md）
ALTER TABLE "identity_credentials" ADD COLUMN IF NOT EXISTS "replaces_credential_id" varchar(36) REFERENCES "identity_credentials"("id") ON DELETE SET NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "identity_credentials_replaces_credential_unique" ON "identity_credentials" ("replaces_credential_id");
