-- 廃止予定のメモと、プリセットキータイプの廃止方法ガイド（spec-inventory-lifecycle.md §3.2）
-- planned_action_note: 廃止予定（planned_action）を宣言した理由のメモ。宣言の取り消しで NULL に戻る
ALTER TABLE "identity_credentials" ADD COLUMN "planned_action_note" varchar(500);

-- 廃止方法（発行元でのキー失効手順）のガイド。公式ドキュメント URL と、
-- seiton が持つテキスト手順の両方を任意で持てる（カスタムキータイプは対象外）
ALTER TABLE "credential_key_type_presets" ADD COLUMN "revocation_guide_url" varchar(2048);
ALTER TABLE "credential_key_type_presets" ADD COLUMN "revocation_guide_text" varchar(2000);
