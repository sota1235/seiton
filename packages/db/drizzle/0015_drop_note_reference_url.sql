-- ノートの参考リンクを削除する（実運用フィードバック）。
-- 外部リンクはメモ本文（body）に記載する運用で十分なため、専用カラムは持たない。
ALTER TABLE "notes" DROP COLUMN "reference_url";
