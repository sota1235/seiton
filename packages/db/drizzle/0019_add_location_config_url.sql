-- Location の実態（外部サービスの設定ページ）へのリンク用カラム。
-- スキャナがロケーションタイプと path から組み立てて保存する。
-- 既存レコードは次回スキャン時に埋まるため backfill は行わない。
ALTER TABLE "identity_locations" ADD COLUMN "config_url" varchar(2048);
