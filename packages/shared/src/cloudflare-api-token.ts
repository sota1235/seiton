import { createHash } from 'node:crypto'

// NOTE: このモジュールは node:crypto に依存するため、クライアントからも import される
// バレル（index.ts）には含めず、`@seiton/shared/cloudflare-api-token` として
// サーバーサイドからのみ import すること。

/**
 * 受け付ける API トークンの最大文字数。API のバリデーション（Zod）でも同じ値を使う。
 * Cloudflare の API トークンは現在 40 文字だが、将来の形式変更に備えて余裕を持たせる。
 */
export const CLOUDFLARE_API_TOKEN_MAX_LENGTH = 128

export type CloudflareApiTokenError = 'too_long' | 'invalid_format' | 'global_api_key'

export type CloudflareApiTokenResult =
  | { ok: true; token: string }
  | { ok: false; error: CloudflareApiTokenError }

/** UI・ログに出す日本語メッセージ。値そのものは含めない */
export const CLOUDFLARE_API_TOKEN_ERROR_MESSAGES: Record<CloudflareApiTokenError, string> = {
  too_long:
    'API トークンが長すぎます。Cloudflare ダッシュボードで発行したトークンをそのまま貼り付けてください',
  invalid_format:
    'API トークンの形式が正しくありません。Cloudflare ダッシュボードで発行したトークン（英数字・ハイフン・アンダースコア）をそのまま貼り付けてください',
  global_api_key:
    'Global API Key は使用できません。Cloudflare ダッシュボードで API トークンを作成し、その値を貼り付けてください',
}

export const CLOUDFLARE_ACCOUNT_ID_ERROR_MESSAGE =
  'Account ID の形式が正しくありません。Cloudflare ダッシュボードに表示される 32 文字の英数字（16 進数）を入力してください'

/**
 * Cloudflare の API トークンを正規化し、形式を検証する。
 *
 * コピー & ペーストで混入しがちな前後の空白・改行を落とした上で、
 * トークンの文字種（英数字・`-`・`_`）と長さを検証する。
 * 値の真正性（実際に有効なトークンか）はここでは検証しない。
 */
export function normalizeCloudflareApiTokenDetailed(input: string): CloudflareApiTokenResult {
  const token = input.trim()
  if (token.length > CLOUDFLARE_API_TOKEN_MAX_LENGTH) return { ok: false, error: 'too_long' }
  // Global API Key（37 文字の 16 進数）は Bearer 認証で使えないため保存前に弾く。
  // 通しても保存には成功してしまい、スキャン実行時まで問題が表面化しない
  if (/^[0-9a-f]{37}$/i.test(token)) return { ok: false, error: 'global_api_key' }
  // 最短長はトークンの取り違え（別の値の貼り付け）検出のための緩い下限
  if (!/^[A-Za-z0-9_-]{20,}$/.test(token)) return { ok: false, error: 'invalid_format' }
  return { ok: true, token }
}

export function normalizeCloudflareApiToken(input: string): string | null {
  const result = normalizeCloudflareApiTokenDetailed(input)
  return result.ok ? result.token : null
}

/**
 * Cloudflare の Account ID を正規化・検証する。32 文字の 16 進数のみ受け付け、
 * 小文字に揃えて返す（ダッシュボードの表示は小文字）。不正な形式は null。
 */
export function normalizeCloudflareAccountId(input: string): string | null {
  const accountId = input.trim().toLowerCase()
  if (!/^[0-9a-f]{32}$/.test(accountId)) return null
  return accountId
}

/**
 * Cloudflare API トークンのフィンガープリント。
 *
 * トークン値の SHA-256 ハッシュ（base64・44 文字）を返し、管理 Credential の
 * identifier_hint に格納する。トークン ID は値からオフラインで導出できない
 * （ID の取得には Cloudflare API の verify 呼び出しが必要）ため、GitHub App
 * 秘密鍵と同様にハッシュで鍵単位の同一性を追い、認証情報の差し替え
 * （＝ローテーション）の検知に使う。
 *
 * トークンは十分なエントロピーを持つランダム値のため、ハッシュから値を
 * 復元することはできない（spec-integration-credential-self-management.md §5.1）。
 * 入力の表記ゆれで値が変わらないよう、正規化してからハッシュする。
 * 正規化できないトークンは null を返す。
 */
export function cloudflareApiTokenFingerprint(input: string): string | null {
  const normalized = normalizeCloudflareApiToken(input)
  if (!normalized) return null
  return createHash('sha256').update(normalized).digest('base64')
}
