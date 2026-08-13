-- Unify credential/location service definitions into shared service_presets / services
-- (spec-unified-service.md). credential_* 側をリネームして正とし、location_* 側を
-- name ベースでマージする。

-- 1. Rename credential-side tables to the unified names
ALTER TABLE "credential_service_presets" RENAME TO "service_presets";
ALTER TABLE "credential_services" RENAME TO "services";
ALTER TABLE "service_presets" RENAME CONSTRAINT "credential_service_presets_name_unique" TO "service_presets_name_unique";
ALTER INDEX "idx_credential_services_org" RENAME TO "idx_services_org";
ALTER INDEX "credential_services_org_preset_unique" RENAME TO "services_org_preset_unique";
ALTER INDEX "credential_services_org_name_unique" RENAME TO "services_org_name_unique";

-- 2. Merge location_service_presets into service_presets (by name)
ALTER TABLE "location_type_presets" DROP CONSTRAINT "location_type_presets_service_preset_id_fkey";

CREATE TEMP TABLE preset_map (old_id varchar(36) PRIMARY KEY, new_id varchar(36) NOT NULL);

-- name 一致（GitHub / Google Cloud / AWS）は credential 側プリセットへ寄せる
INSERT INTO preset_map (old_id, new_id)
SELECT lsp.id, sp.id
FROM location_service_presets lsp
JOIN service_presets sp ON sp.name = lsp.name;

-- location 側にしかないプリセットは ID を保ったままコピー（repoint 不要になる）
INSERT INTO service_presets (id, name, integration_type, display_order, created_at, updated_at)
SELECT lsp.id, lsp.name, lsp.integration_type, lsp.display_order, lsp.created_at, lsp.updated_at
FROM location_service_presets lsp
WHERE NOT EXISTS (SELECT 1 FROM preset_map pm WHERE pm.old_id = lsp.id);

INSERT INTO preset_map (old_id, new_id)
SELECT lsp.id, lsp.id
FROM location_service_presets lsp
WHERE NOT EXISTS (SELECT 1 FROM preset_map pm WHERE pm.old_id = lsp.id);

UPDATE location_type_presets ltp
SET service_preset_id = pm.new_id
FROM preset_map pm
WHERE ltp.service_preset_id = pm.old_id AND pm.new_id <> pm.old_id;

ALTER TABLE "location_type_presets"
  ADD CONSTRAINT "location_type_presets_service_preset_id_fkey"
  FOREIGN KEY ("service_preset_id") REFERENCES "service_presets"("id");

-- NOTE: location_service_presets は location_services.preset_id が参照しているため、
--       location_services を DROP する手順 3 の後で DROP する

-- 3. Merge location_services into services (per organization)
ALTER TABLE "location_types" DROP CONSTRAINT "location_types_service_id_fkey";
ALTER TABLE "identity_locations" DROP CONSTRAINT "identity_locations_service_id_fkey";

CREATE TEMP TABLE svc_map (old_id varchar(36) PRIMARY KEY, new_id varchar(36) NOT NULL);

-- a. プリセット由来: 同一組織で同じプリセットの services 行があればそこへ寄せる
INSERT INTO svc_map (old_id, new_id)
SELECT ls.id, s.id
FROM location_services ls
JOIN preset_map pm ON pm.old_id = ls.preset_id
JOIN services s ON s.organization_id = ls.organization_id AND s.preset_id = pm.new_id
WHERE ls.preset_id IS NOT NULL;

-- b. name 一致: 残りは (organization_id, name) で寄せる（両側の同名カスタムは同一サービスとみなす）
INSERT INTO svc_map (old_id, new_id)
SELECT ls.id, s.id
FROM location_services ls
JOIN services s ON s.organization_id = ls.organization_id AND s.name = ls.name
WHERE NOT EXISTS (SELECT 1 FROM svc_map m WHERE m.old_id = ls.id);

-- b'. プリセット由来の行が name 一致で credential 側カスタムへマージされた場合、
--     マージ先をプリセット由来へ昇格させる（再有効化時の同名衝突を防ぐ）
UPDATE services s
SET preset_id = pm.new_id, updated_at = now()
FROM svc_map m
JOIN location_services ls ON ls.id = m.old_id
JOIN preset_map pm ON pm.old_id = ls.preset_id
WHERE s.id = m.new_id AND s.preset_id IS NULL;

-- c. どちらにも該当しない location_services は ID を保ったまま services へコピー
INSERT INTO services (id, organization_id, preset_id, name, icon_url, is_active, created_at, updated_at)
SELECT ls.id, ls.organization_id, pm.new_id, ls.name, NULL, ls.is_active, ls.created_at, ls.updated_at
FROM location_services ls
LEFT JOIN preset_map pm ON pm.old_id = ls.preset_id
WHERE NOT EXISTS (SELECT 1 FROM svc_map m WHERE m.old_id = ls.id);

INSERT INTO svc_map (old_id, new_id)
SELECT ls.id, ls.id
FROM location_services ls
WHERE NOT EXISTS (SELECT 1 FROM svc_map m WHERE m.old_id = ls.id);

-- d. is_active は OR マージ（どちらかで有効なら有効。参照中のものが使えなくなる事故を防ぐ）
UPDATE services s
SET is_active = true, updated_at = now()
FROM svc_map m
JOIN location_services ls ON ls.id = m.old_id
WHERE s.id = m.new_id AND ls.is_active AND NOT s.is_active;

-- e. 子テーブルをマージ先へ付け替え
UPDATE location_types lt
SET service_id = m.new_id
FROM svc_map m
WHERE lt.service_id = m.old_id AND m.new_id <> m.old_id;

UPDATE identity_locations il
SET service_id = m.new_id
FROM svc_map m
WHERE il.service_id = m.old_id AND m.new_id <> m.old_id;

DROP TABLE "location_services";
DROP TABLE "location_service_presets";

-- 4. Re-add FKs pointing at the unified services table
ALTER TABLE "location_types"
  ADD CONSTRAINT "location_types_service_id_fkey"
  FOREIGN KEY ("service_id") REFERENCES "services"("id") ON DELETE CASCADE;

ALTER TABLE "identity_locations"
  ADD CONSTRAINT "identity_locations_service_id_fkey"
  FOREIGN KEY ("service_id") REFERENCES "services"("id");
