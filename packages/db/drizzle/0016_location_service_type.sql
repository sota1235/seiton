-- Location service/type tables (mirroring credential service/key type) and
-- migration of identity_locations from free-text integration_type/location_type
-- to FK references. Also removes the dummy "manual" integrations.

-- 1. Create global preset tables
CREATE TABLE "location_service_presets" (
  "id" varchar(36) PRIMARY KEY NOT NULL,
  "name" varchar(100) NOT NULL,
  "integration_type" varchar(50),
  "display_order" integer NOT NULL DEFAULT 0,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "location_service_presets_name_unique" UNIQUE("name")
);

CREATE TABLE "location_type_presets" (
  "id" varchar(36) PRIMARY KEY NOT NULL,
  "service_preset_id" varchar(36) NOT NULL REFERENCES "location_service_presets"("id"),
  "name" varchar(100) NOT NULL,
  "key" varchar(50) NOT NULL,
  "display_order" integer NOT NULL DEFAULT 0,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "location_type_presets_key_unique" UNIQUE("key")
);

CREATE UNIQUE INDEX "location_type_presets_service_name_unique" ON "location_type_presets" ("service_preset_id", "name");

-- 2. Create per-org tables
CREATE TABLE "location_services" (
  "id" varchar(36) PRIMARY KEY NOT NULL,
  "organization_id" varchar(36) NOT NULL REFERENCES "organizations"("id"),
  "preset_id" varchar(36) REFERENCES "location_service_presets"("id"),
  "name" varchar(100) NOT NULL,
  "is_active" boolean NOT NULL DEFAULT true,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX "idx_location_services_org" ON "location_services" ("organization_id");
CREATE UNIQUE INDEX "location_services_org_preset_unique" ON "location_services" ("organization_id", "preset_id");
CREATE UNIQUE INDEX "location_services_org_name_unique" ON "location_services" ("organization_id", "name");

CREATE TABLE "location_types" (
  "id" varchar(36) PRIMARY KEY NOT NULL,
  "service_id" varchar(36) NOT NULL REFERENCES "location_services"("id") ON DELETE CASCADE,
  "preset_id" varchar(36) REFERENCES "location_type_presets"("id"),
  "name" varchar(100) NOT NULL,
  "key" varchar(50),
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX "idx_location_types_service" ON "location_types" ("service_id");
CREATE INDEX "idx_location_types_key" ON "location_types" ("key");
CREATE UNIQUE INDEX "location_types_service_preset_unique" ON "location_types" ("service_id", "preset_id");
CREATE UNIQUE INDEX "location_types_service_name_unique" ON "location_types" ("service_id", "name");

-- 3. Seed global presets (idempotent; pnpm db:seed inserts the same rows keyed by name/key)
-- NOTE: プリセットの正本は packages/db/src/seeds/location-presets.ts と
--       packages/db/src/location-type-keys.ts。この DO ブロックは backfill 前提の
--       凍結スナップショットであり、将来のプリセット追加は seed 側にのみ行うこと
DO $$
DECLARE
  svc_id varchar(36);
BEGIN
  -- GitHub
  INSERT INTO location_service_presets (id, name, integration_type, display_order)
  SELECT gen_random_uuid()::text, 'GitHub', 'github', 0
  WHERE NOT EXISTS (SELECT 1 FROM location_service_presets WHERE name = 'GitHub');
  SELECT id INTO svc_id FROM location_service_presets WHERE name = 'GitHub';
  INSERT INTO location_type_presets (id, service_preset_id, name, key, display_order)
  SELECT gen_random_uuid()::text, svc_id, t.name, t.key, t.display_order
  FROM (VALUES
    ('Repository Secret', 'github_repo_secret', 0),
    ('Organization Secret', 'github_org_secret', 1),
    ('Environment Secret', 'github_env_secret', 2),
    ('Repository', 'github_repo', 3)
  ) AS t(name, key, display_order)
  WHERE NOT EXISTS (SELECT 1 FROM location_type_presets p WHERE p.key = t.key);

  -- Google Cloud
  INSERT INTO location_service_presets (id, name, integration_type, display_order)
  SELECT gen_random_uuid()::text, 'Google Cloud', 'gcp', 1
  WHERE NOT EXISTS (SELECT 1 FROM location_service_presets WHERE name = 'Google Cloud');
  SELECT id INTO svc_id FROM location_service_presets WHERE name = 'Google Cloud';
  INSERT INTO location_type_presets (id, service_preset_id, name, key, display_order)
  SELECT gen_random_uuid()::text, svc_id, t.name, t.key, t.display_order
  FROM (VALUES
    ('Secret Manager', 'gcp_secret_manager', 0),
    ('Service Account Key', 'gcp_sa_key', 1)
  ) AS t(name, key, display_order)
  WHERE NOT EXISTS (SELECT 1 FROM location_type_presets p WHERE p.key = t.key);

  -- AWS
  INSERT INTO location_service_presets (id, name, integration_type, display_order)
  SELECT gen_random_uuid()::text, 'AWS', 'aws', 2
  WHERE NOT EXISTS (SELECT 1 FROM location_service_presets WHERE name = 'AWS');
  SELECT id INTO svc_id FROM location_service_presets WHERE name = 'AWS';
  INSERT INTO location_type_presets (id, service_preset_id, name, key, display_order)
  SELECT gen_random_uuid()::text, svc_id, t.name, t.key, t.display_order
  FROM (VALUES
    ('IAM Access Key', 'aws_iam_key', 0),
    ('Secrets Manager', 'aws_secrets_manager', 1)
  ) AS t(name, key, display_order)
  WHERE NOT EXISTS (SELECT 1 FROM location_type_presets p WHERE p.key = t.key);
END $$;

-- 4. Add new FK columns as NULLABLE first (to allow data migration)
ALTER TABLE "identity_locations" ADD COLUMN "service_id" varchar(36) REFERENCES "location_services"("id");
ALTER TABLE "identity_locations" ADD COLUMN "type_id" varchar(36) REFERENCES "location_types"("id");

-- 5. Backfill per organization
DO $$
DECLARE
  org_itype RECORD;
  preset_rec RECORD;
  org_rec RECORD;
  svc_id varchar(36);
  manual_type_id varchar(36);
BEGIN
  -- a. Activate preset services for each org × integration_type present in identity_locations
  FOR org_itype IN
    SELECT DISTINCT organization_id, integration_type FROM identity_locations
  LOOP
    SELECT * INTO preset_rec FROM location_service_presets
    WHERE integration_type = org_itype.integration_type;
    IF NOT FOUND THEN
      CONTINUE; -- 'other' etc.: handled in step d
    END IF;

    SELECT id INTO svc_id FROM location_services
    WHERE organization_id = org_itype.organization_id AND preset_id = preset_rec.id;
    IF NOT FOUND THEN
      svc_id := gen_random_uuid()::text;
      INSERT INTO location_services (id, organization_id, preset_id, name)
      VALUES (svc_id, org_itype.organization_id, preset_rec.id, preset_rec.name);
      INSERT INTO location_types (id, service_id, preset_id, name, key)
      SELECT gen_random_uuid()::text, svc_id, p.id, p.name, p.key
      FROM location_type_presets p WHERE p.service_preset_id = preset_rec.id;
    END IF;
  END LOOP;

  -- b. Scanner rows: resolve by location_type = location_types.key
  UPDATE identity_locations il
  SET service_id = lt.service_id,
      type_id = lt.id
  FROM location_types lt
  JOIN location_services ls ON ls.id = lt.service_id
  WHERE il.location_type = lt.key
    AND ls.organization_id = il.organization_id
    AND il.service_id IS NULL;

  -- c. Manual rows with a known integration_type: preset service + custom type "Manual"
  FOR org_itype IN
    SELECT DISTINCT organization_id, integration_type FROM identity_locations
    WHERE service_id IS NULL AND location_type = 'manual' AND integration_type <> 'other'
  LOOP
    SELECT ls.id INTO svc_id FROM location_services ls
    JOIN location_service_presets p ON p.id = ls.preset_id
    WHERE ls.organization_id = org_itype.organization_id
      AND p.integration_type = org_itype.integration_type;
    IF NOT FOUND THEN
      CONTINUE;
    END IF;

    SELECT id INTO manual_type_id FROM location_types
    WHERE service_id = svc_id AND name = 'Manual';
    IF NOT FOUND THEN
      manual_type_id := gen_random_uuid()::text;
      INSERT INTO location_types (id, service_id, name) VALUES (manual_type_id, svc_id, 'Manual');
    END IF;

    UPDATE identity_locations
    SET service_id = svc_id, type_id = manual_type_id
    WHERE organization_id = org_itype.organization_id
      AND integration_type = org_itype.integration_type
      AND location_type = 'manual'
      AND service_id IS NULL;
  END LOOP;

  -- d. Rows with integration_type = 'other': custom service "Other" + custom type "Manual"
  FOR org_rec IN
    SELECT DISTINCT organization_id FROM identity_locations
    WHERE service_id IS NULL AND integration_type = 'other'
  LOOP
    SELECT id INTO svc_id FROM location_services
    WHERE organization_id = org_rec.organization_id AND name = 'Other';
    IF NOT FOUND THEN
      svc_id := gen_random_uuid()::text;
      INSERT INTO location_services (id, organization_id, name)
      VALUES (svc_id, org_rec.organization_id, 'Other');
    END IF;

    SELECT id INTO manual_type_id FROM location_types
    WHERE service_id = svc_id AND name = 'Manual';
    IF NOT FOUND THEN
      manual_type_id := gen_random_uuid()::text;
      INSERT INTO location_types (id, service_id, name) VALUES (manual_type_id, svc_id, 'Manual');
    END IF;

    UPDATE identity_locations
    SET service_id = svc_id, type_id = manual_type_id
    WHERE organization_id = org_rec.organization_id
      AND integration_type = 'other'
      AND service_id IS NULL;
  END LOOP;
END $$;

-- 6. Make new columns NOT NULL and drop the old free-text columns
-- (fails loudly if any row could not be resolved above)
ALTER TABLE "identity_locations" ALTER COLUMN "service_id" SET NOT NULL;
ALTER TABLE "identity_locations" ALTER COLUMN "type_id" SET NOT NULL;
-- dropping location_type also drops the old unique index (integration_id, location_type, identifier)
ALTER TABLE "identity_locations" DROP COLUMN "integration_type";
ALTER TABLE "identity_locations" DROP COLUMN "location_type";

-- 7. New indexes
CREATE INDEX "idx_identity_locations_service" ON "identity_locations" ("service_id");
CREATE INDEX "idx_identity_locations_type" ON "identity_locations" ("type_id");
CREATE UNIQUE INDEX "identity_locations_integration_type_identifier_unique"
  ON "identity_locations" ("integration_id", "type_id", "identifier");
-- soft-delete 済みの行は一意性の対象外（UI 非表示の行が再登録をブロックしないように）
CREATE UNIQUE INDEX "identity_locations_manual_service_identifier_unique"
  ON "identity_locations" ("organization_id", "service_id", "identifier")
  WHERE "integration_id" IS NULL AND "deleted_at" IS NULL;

-- 8. Retire the dummy "manual" integrations
ALTER TABLE "identity_locations" ALTER COLUMN "integration_id" DROP NOT NULL;
UPDATE "identity_locations" SET "integration_id" = NULL
WHERE "integration_id" IN (SELECT "id" FROM "integrations" WHERE "type" = 'manual');
DELETE FROM "scan_logs"
WHERE "integration_id" IN (SELECT "id" FROM "integrations" WHERE "type" = 'manual');
DELETE FROM "integrations" WHERE "type" = 'manual';
