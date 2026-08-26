-- Credential の最終使用日時。
-- AWS の IAM アクセスキーはスキャナが GetAccessKeyLastUsed で取得して埋める。
-- 「作られてから一度も使われていない」「長期間使われていない」鍵の判別に使う。
-- 一度も使われていない場合と、そもそも取得できない場合はいずれも NULL のままにする
-- （両者を区別する必要が出たら別カラムを検討する）。
-- 既存レコードは次回スキャン時に埋まるため backfill は行わない。
ALTER TABLE "identity_credentials" ADD COLUMN "last_used_at" timestamp with time zone;
