-- Expand identifier_hint column from varchar(20) to varchar(50)
-- to store full GCP SA key IDs

ALTER TABLE "identity_credentials" ALTER COLUMN "identifier_hint" SET DATA TYPE varchar(50);
