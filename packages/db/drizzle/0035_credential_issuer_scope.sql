-- 発行元の一覧を取得する単位（Google Cloud のプロジェクト ID など）を記録する列を追加する。
-- 一部のプロジェクトで取得に失敗しても、取得できたプロジェクトの消失は判定できるようにする。
-- 既存の行は NULL のままで、次に一覧で見つかったスキャンで埋まる
ALTER TABLE "identity_credentials" ADD COLUMN IF NOT EXISTS "issuer_scope" varchar(100);
