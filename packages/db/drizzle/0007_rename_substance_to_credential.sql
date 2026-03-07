-- Rename "substance" to "credential" across all tables, columns, and indexes

-- Table renames
ALTER TABLE "identity_substances" RENAME TO "identity_credentials";
ALTER TABLE "substance_admins" RENAME TO "credential_admins";

-- Column renames
ALTER TABLE "nhi_links" RENAME COLUMN "substance_id" TO "credential_id";
ALTER TABLE "credential_admins" RENAME COLUMN "substance_id" TO "credential_id";

-- Index renames
ALTER INDEX "idx_nhi_links_substance" RENAME TO "idx_nhi_links_credential";
ALTER INDEX "nhi_links_location_substance_unique" RENAME TO "nhi_links_location_credential_unique";
ALTER INDEX "idx_substance_admins_substance" RENAME TO "idx_credential_admins_credential";
ALTER INDEX "idx_substance_admins_user" RENAME TO "idx_credential_admins_user";
ALTER INDEX "substance_admins_substance_user_unique" RENAME TO "credential_admins_credential_user_unique";
