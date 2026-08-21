/**
 * サービスアカウントキー JSON からキー ID（private_key_id）を取り出す。
 *
 * キー ID は Google Cloud Console にも表示される公開識別子でありシークレット値ではない。
 * スキャナが SA キー Credential の identifier_hint に格納する IAM API の keyId と
 * 同じ値のため、管理 Credential の重複排除キーとして使う
 * （spec-integration-credential-self-management.md §5.7）。
 *
 * NOTE: キー JSON のバリデーション・正規化は `@seiton/shared/gcp-service-account-key` の
 * `normalizeServiceAccountKeyJson` を使うこと。かつてここにあった
 * `isValidServiceAccountKeyJson` は private_key の中身を検証しない弱いチェックで、
 * 壊れたキーを受理してしまうため廃止した。
 */
export function extractServiceAccountKeyId(json: string): string | null {
  try {
    const parsed = JSON.parse(json) as Record<string, unknown>
    if (typeof parsed !== 'object' || parsed === null) return null
    const keyId = parsed['private_key_id']
    if (typeof keyId !== 'string' || !keyId) return null
    return keyId
  } catch {
    return null
  }
}
