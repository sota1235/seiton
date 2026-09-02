-- Location の soft delete をアーカイブに再定義する（docs/spec-inventory-lifecycle.md §3.2）。
-- UI 上の表現を「アーカイブ」（復元可能）に統一し、列名も意味に合わせる。
-- Postgres は列リネイム時にインデックスの述語（WHERE deleted_at IS NULL）も自動で追随する
ALTER TABLE "identity_locations" RENAME COLUMN "deleted_at" TO "archived_at";
--> statement-breakpoint
ALTER INDEX "idx_identity_locations_deleted" RENAME TO "idx_identity_locations_archived";
