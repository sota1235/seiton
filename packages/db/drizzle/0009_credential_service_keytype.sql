-- Create credential service/key type preset and per-org tables
-- and migrate identity_credentials from free-text to FK references

-- 1. Create global preset tables
CREATE TABLE "credential_service_presets" (
  "id" varchar(36) PRIMARY KEY NOT NULL,
  "name" varchar(100) NOT NULL,
  "icon_url" varchar(2048),
  "integration_type" varchar(50),
  "display_order" integer NOT NULL DEFAULT 0,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "credential_service_presets_name_unique" UNIQUE("name")
);

CREATE TABLE "credential_key_type_presets" (
  "id" varchar(36) PRIMARY KEY NOT NULL,
  "service_preset_id" varchar(36) NOT NULL REFERENCES "credential_service_presets"("id"),
  "name" varchar(100) NOT NULL,
  "display_order" integer NOT NULL DEFAULT 0,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX "credential_key_type_presets_service_name_unique" ON "credential_key_type_presets" ("service_preset_id", "name");

-- 2. Create per-org tables
CREATE TABLE "credential_services" (
  "id" varchar(36) PRIMARY KEY NOT NULL,
  "organization_id" varchar(36) NOT NULL REFERENCES "organizations"("id"),
  "preset_id" varchar(36) REFERENCES "credential_service_presets"("id"),
  "name" varchar(100) NOT NULL,
  "icon_url" varchar(2048),
  "is_active" boolean NOT NULL DEFAULT true,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX "idx_credential_services_org" ON "credential_services" ("organization_id");
CREATE UNIQUE INDEX "credential_services_org_preset_unique" ON "credential_services" ("organization_id", "preset_id");
CREATE UNIQUE INDEX "credential_services_org_name_unique" ON "credential_services" ("organization_id", "name");

CREATE TABLE "credential_key_types" (
  "id" varchar(36) PRIMARY KEY NOT NULL,
  "service_id" varchar(36) NOT NULL REFERENCES "credential_services"("id") ON DELETE CASCADE,
  "preset_id" varchar(36) REFERENCES "credential_key_type_presets"("id"),
  "name" varchar(100) NOT NULL,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX "idx_credential_key_types_service" ON "credential_key_types" ("service_id");
CREATE UNIQUE INDEX "credential_key_types_service_preset_unique" ON "credential_key_types" ("service_id", "preset_id");
CREATE UNIQUE INDEX "credential_key_types_service_name_unique" ON "credential_key_types" ("service_id", "name");

-- 3. Add new FK columns as NULLABLE first (to allow data migration)
ALTER TABLE "identity_credentials" ADD COLUMN "service_id" varchar(36) REFERENCES "credential_services"("id");
ALTER TABLE "identity_credentials" ADD COLUMN "key_type_id" varchar(36) REFERENCES "credential_key_types"("id");

-- 4. Create a fallback "Other" service per org that has existing credentials,
--    and map all existing credentials to it
DO $$
DECLARE
  org_rec RECORD;
  fallback_svc_id varchar(36);
  fallback_kt_id varchar(36);
  cred_rec RECORD;
  kt_id varchar(36);
BEGIN
  FOR org_rec IN
    SELECT DISTINCT organization_id FROM identity_credentials
  LOOP
    -- Create fallback service "Other" for the org
    fallback_svc_id := substr(md5(random()::text || clock_timestamp()::text), 1, 25);
    INSERT INTO credential_services (id, organization_id, name)
    VALUES (fallback_svc_id, org_rec.organization_id, 'Other')
    ON CONFLICT DO NOTHING;

    -- Get the actual ID (may already exist)
    SELECT id INTO fallback_svc_id FROM credential_services
    WHERE organization_id = org_rec.organization_id AND name = 'Other';

    -- For each distinct key_type in this org's credentials, create a key type
    FOR cred_rec IN
      SELECT DISTINCT key_type FROM identity_credentials
      WHERE organization_id = org_rec.organization_id
    LOOP
      kt_id := substr(md5(random()::text || clock_timestamp()::text), 1, 25);
      INSERT INTO credential_key_types (id, service_id, name)
      VALUES (kt_id, fallback_svc_id, cred_rec.key_type)
      ON CONFLICT DO NOTHING;
    END LOOP;

    -- Map existing credentials to the fallback service and corresponding key type
    UPDATE identity_credentials ic
    SET service_id = fallback_svc_id,
        key_type_id = (
          SELECT ckt.id FROM credential_key_types ckt
          WHERE ckt.service_id = fallback_svc_id AND ckt.name = ic.key_type
        )
    WHERE ic.organization_id = org_rec.organization_id
      AND ic.service_id IS NULL;
  END LOOP;
END $$;

-- 5. Now make the columns NOT NULL
ALTER TABLE "identity_credentials" ALTER COLUMN "service_id" SET NOT NULL;
ALTER TABLE "identity_credentials" ALTER COLUMN "key_type_id" SET NOT NULL;

-- 6. Drop old columns
ALTER TABLE "identity_credentials" DROP COLUMN "service_name";
ALTER TABLE "identity_credentials" DROP COLUMN "key_type";

-- 7. Add indexes on the new FK columns
CREATE INDEX "idx_identity_credentials_service" ON "identity_credentials" ("service_id");
CREATE INDEX "idx_identity_credentials_key_type" ON "identity_credentials" ("key_type_id");
