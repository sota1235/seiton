-- Backfill credential key type presets for GitHub / Google Cloud / AWS and
-- remove key-type-like entries from location type presets.
--
-- 背景: staging では seed 未実行のまま 0016 が location 側プリセットを SQL で投入し、
-- 0017 の統合でそれがそのまま service_presets になったため、GitHub / Google Cloud / AWS の
-- キータイププリセットが 0 件のままになっている（GCP スキャナの SA キー / API キーの
-- Credential 作成が resolveServiceKeyType の失敗で skip され続ける）。
-- あわせて 0016 が location タイプとして投入した「Service Account Key (gcp_sa_key)」
-- 「IAM Access Key (aws_iam_key)」はキーの種類（キータイプ）であって置き場ではないため撤去する。
--
-- NOTE: プリセットの正本は packages/db/src/seeds/service-presets.ts。この migration は
--       0016 と同じく backfill 前提の凍結スナップショットであり、将来のプリセット追加は
--       seed 側にのみ行うこと

-- 1. キータイププリセットの backfill（seed 済み環境でも冪等になるよう name で存在チェック）
DO $$
DECLARE
  svc_id varchar(36);
BEGIN
  -- GitHub
  SELECT id INTO svc_id FROM service_presets WHERE name = 'GitHub';
  IF FOUND THEN
    INSERT INTO credential_key_type_presets (id, service_preset_id, name, display_order)
    SELECT gen_random_uuid()::text, svc_id, t.name, t.display_order
    FROM (VALUES
      ('PAT (classic)', 0),
      ('PAT (fine-grained)', 1),
      ('GitHub App Private Key', 2),
      ('Deploy Key', 3)
    ) AS t(name, display_order)
    WHERE NOT EXISTS (
      SELECT 1 FROM credential_key_type_presets p
      WHERE p.service_preset_id = svc_id AND p.name = t.name
    );
  END IF;

  -- Google Cloud
  SELECT id INTO svc_id FROM service_presets WHERE name = 'Google Cloud';
  IF FOUND THEN
    INSERT INTO credential_key_type_presets (id, service_preset_id, name, display_order)
    SELECT gen_random_uuid()::text, svc_id, t.name, t.display_order
    FROM (VALUES
      ('Service Account Key', 0),
      ('API Key', 1)
    ) AS t(name, display_order)
    WHERE NOT EXISTS (
      SELECT 1 FROM credential_key_type_presets p
      WHERE p.service_preset_id = svc_id AND p.name = t.name
    );
  END IF;

  -- AWS
  SELECT id INTO svc_id FROM service_presets WHERE name = 'AWS';
  IF FOUND THEN
    INSERT INTO credential_key_type_presets (id, service_preset_id, name, display_order)
    SELECT gen_random_uuid()::text, svc_id, t.name, t.display_order
    FROM (VALUES
      ('IAM Access Key', 0)
    ) AS t(name, display_order)
    WHERE NOT EXISTS (
      SELECT 1 FROM credential_key_type_presets p
      WHERE p.service_preset_id = svc_id AND p.name = t.name
    );
  END IF;
END $$;

-- 2. 有効化済みの組織サービスへキータイプを配布する。
--    スキャン時の syncMissingPresetTypes でも自己修復されるが、スキャンが走らない組織でも
--    Credential 作成フォームからすぐ選択できるようにここで補充する
--    （同名のカスタムキータイプが既にある場合は unique 違反を避けるためスキップ）
INSERT INTO credential_key_types (id, service_id, preset_id, name)
SELECT gen_random_uuid()::text, s.id, p.id, p.name
FROM services s
JOIN credential_key_type_presets p ON p.service_preset_id = s.preset_id
WHERE s.preset_id IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM credential_key_types ckt
    WHERE ckt.service_id = s.id AND (ckt.preset_id = p.id OR ckt.name = p.name)
  );

-- 3. キータイプであるべき location タイプ（gcp_sa_key / aws_iam_key）の撤去。
--    組織コピーのうち identity_locations（soft-delete 済み含む）から参照されている行は
--    削除できないためカスタムタイプへ降格し、未参照の行は削除する
UPDATE location_types lt
SET preset_id = NULL, key = NULL, updated_at = now()
WHERE lt.preset_id IN (
    SELECT id FROM location_type_presets WHERE key IN ('gcp_sa_key', 'aws_iam_key')
  )
  AND EXISTS (SELECT 1 FROM identity_locations il WHERE il.type_id = lt.id);

DELETE FROM location_types lt
WHERE lt.preset_id IN (
  SELECT id FROM location_type_presets WHERE key IN ('gcp_sa_key', 'aws_iam_key')
);

DELETE FROM location_type_presets WHERE key IN ('gcp_sa_key', 'aws_iam_key');
