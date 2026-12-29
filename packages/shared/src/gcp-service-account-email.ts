/**
 * Google Cloud サービスアカウントのメールアドレス検証。
 *
 * キーレス連携（impersonation）では、預かる接続情報がこのメールアドレスのみになる
 * （docs/specs/spec-gcp-keyless.md 案 B）。メールアドレスは公開識別子でありシークレット値ではない。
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

/**
 * テナント SA の account_id 部分（`@` の前）の長さ制約。
 * Google Cloud の仕様: 6〜30 文字、先頭は英字、小文字英数字とハイフンのみ。
 */
export const GCP_SERVICE_ACCOUNT_ACCOUNT_ID_MIN_LENGTH = 6
export const GCP_SERVICE_ACCOUNT_ACCOUNT_ID_MAX_LENGTH = 30

const TENANT_ACCOUNT_ID_PREFIX = 'tenant-'

/**
 * seiton の組織 ID からテナント SA の account_id を導出する。
 *
 * 同じ組織 ID からは常に同じ account_id が出る（純粋関数）。プロビジョニングを
 * 冪等にするため、また作成済み SA を台帳なしでも再導出できるようにするため。
 *
 * 組織 ID は CUID2（小文字英数字）なので、そのまま account_id の文字種制約を満たす。
 * 30 文字の上限に収めるため接頭辞の後ろを切り詰める。先頭 1 文字が数字だと
 * Google 側の「先頭は英字」制約に触れるが、接頭辞があるため常に `t` で始まる。
 */
export function buildTenantServiceAccountId(organizationId: string): string | null {
  const normalized = organizationId.trim().toLowerCase()
  if (!/^[a-z0-9]+$/.test(normalized)) return null

  const budget = GCP_SERVICE_ACCOUNT_ACCOUNT_ID_MAX_LENGTH - TENANT_ACCOUNT_ID_PREFIX.length
  const accountId = `${TENANT_ACCOUNT_ID_PREFIX}${normalized.slice(0, budget)}`
  if (accountId.length < GCP_SERVICE_ACCOUNT_ACCOUNT_ID_MIN_LENGTH) return null
  return accountId
}

/** account_id と収容プロジェクト ID から SA のメールアドレスを組み立てる */
export function buildServiceAccountEmail(accountId: string, projectId: string): string {
  return `${accountId}@${projectId}.iam.gserviceaccount.com`
}
