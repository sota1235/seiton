-- スキャナが Location をアーカイブした理由を記録する列を追加する。
-- 設置先の API が無効化された場合（api_disabled）は、中のシークレットが残っている可能性があるため、
-- 削除された場合と案内を分ける
ALTER TABLE "identity_locations" ADD COLUMN IF NOT EXISTS "archived_reason" varchar(50);
