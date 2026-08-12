-- 既存組織へデフォルトのメモテンプレート「標準テンプレート」を初期データとして投入する。
-- 新規組織はサインイン時の組織作成処理（apps/web/src/lib/sign-in-callback.ts）で投入される。
-- 本文は packages/shared/src/note-template-default.ts の DEFAULT_NOTE_TEMPLATE のコピー。
-- 投入後は通常のテンプレートとして編集・削除できる（同名テンプレートが既にある組織はスキップ）。
INSERT INTO "note_templates" ("id", "organization_id", "name", "body")
SELECT
  gen_random_uuid()::text,
  o."id",
  '標準テンプレート',
  '## 概要
（このノートが束ねるキーの用途・背景を記載する）

## 影響範囲
（漏洩・停止時に影響を受けるシステム・データ）

## Revoke / ローテーション手順
1.

## 関連リンク
- Runbook:
- ダッシュボード:
'
FROM "organizations" o
WHERE NOT EXISTS (
  SELECT 1 FROM "note_templates" t
  WHERE t."organization_id" = o."id" AND t."name" = '標準テンプレート'
);
