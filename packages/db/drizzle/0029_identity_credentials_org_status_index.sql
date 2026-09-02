-- 要対応タスクの導出・一覧はすべて organization_id + status で絞るため、複合インデックスを追加する
-- （identity_credentials にはこれまで organization_id 単独のインデックスもなかった）
CREATE INDEX IF NOT EXISTS "idx_identity_credentials_org_status" ON "identity_credentials" ("organization_id", "status");
