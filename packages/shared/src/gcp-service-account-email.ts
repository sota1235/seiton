/**
 * Google Cloud サービスアカウントのメールアドレス検証。
 *
 * キーレス連携（impersonation）では、預かる接続情報がこのメールアドレスのみになる
 * （docs/spec-gcp-keyless.md 案 B）。メールアドレスは公開識別子でありシークレット値ではない。
 *
 * 受理する形式:
 * - `{account-id}@{project-id}.iam.gserviceaccount.com`（ユーザー作成 SA / テナント SA）
 * - `{project-number}-compute@developer.gserviceaccount.com` 等の Google 管理 SA
 *   （将来の案 C: 顧客 SA impersonation でも同じ検証を使えるよう広めに許容する）
 */

/** RFC 5321 のメールアドレス上限に合わせる（database-column-limits ルール準拠） */
export const GCP_SERVICE_ACCOUNT_EMAIL_MAX_LENGTH = 254

const SERVICE_ACCOUNT_EMAIL_REGEX =
  /^[a-z0-9-]{1,100}@[a-z0-9-]{1,100}(\.[a-z0-9-]{1,63})*\.gserviceaccount\.com$/

/**
 * サービスアカウントメールを正規化して返す。形式が不正な場合は null。
 * 前後の空白を落とし、小文字に揃える（SA メールは小文字のみで発行される）。
 *
 * 入力は unknown で受ける: credentials DB のペイロードはスキーマ検証なしで
 * JSON.parse されるため、手動投入されたレコードのフィールド欠落・型違いが
 * TypeError でクラッシュせず「形式不正」として扱われるようにする
 */
export function normalizeGCPServiceAccountEmail(input: unknown): string | null {
  if (typeof input !== 'string') return null
  const email = input.trim().toLowerCase()
  if (!email || email.length > GCP_SERVICE_ACCOUNT_EMAIL_MAX_LENGTH) return null
  if (!SERVICE_ACCOUNT_EMAIL_REGEX.test(email)) return null
  return email
}
