import { createHash } from 'node:crypto'
import { normalizeOnePasswordAccountUrl } from './onepassword'

// NOTE: このモジュールは node:crypto に依存するため、クライアントからも import される
// バレル（index.ts）には含めず、`@seiton/shared/onepassword-service-account-token` として
// サーバーサイドからのみ import すること。

/**
 * 受け付ける Service Account トークンの最大文字数。API のバリデーション（Zod）でも同じ値を使う。
 * 1Password の Service Account トークンは実測 1KB 程度のため、将来の形式変更に備えて余裕を持たせる。
 */
export const ONEPASSWORD_SERVICE_ACCOUNT_TOKEN_MAX_LENGTH = 4096

export type OnePasswordServiceAccountTokenError = 'too_long' | 'invalid_format'

export type OnePasswordServiceAccountTokenResult =
  | { ok: true; token: string }
  | { ok: false; error: OnePasswordServiceAccountTokenError }

/** UI・ログに出す日本語メッセージ。値そのものは含めない */
export const ONEPASSWORD_SERVICE_ACCOUNT_TOKEN_ERROR_MESSAGES: Record<
  OnePasswordServiceAccountTokenError,
  string
> = {
  too_long:
    'Service Account トークンが長すぎます。1Password で発行したトークンをそのまま貼り付けてください',
  invalid_format:
    'Service Account トークンの形式が正しくありません。1Password で発行した「ops_」で始まるトークンをそのまま貼り付けてください',
}

/**
 * 1Password の Service Account トークンを正規化し、形式を検証する。
 *
 * コピー & ペーストで混入しがちな前後の空白・改行を落とした上で、
 * プレフィックス（`ops_`）と文字種・長さを検証する。
 * 値の真正性（実際に有効なトークンか）はここでは検証しない。
 */
export function normalizeOnePasswordServiceAccountTokenDetailed(
  input: string,
): OnePasswordServiceAccountTokenResult {
  const token = input.trim()
  if (token.length > ONEPASSWORD_SERVICE_ACCOUNT_TOKEN_MAX_LENGTH) {
    return { ok: false, error: 'too_long' }
  }
  // `ops_` プレフィックス + base64（url-safe / 標準の両方を許容）。
  // 最短長は別の値の貼り付け（取り違え）検出のための緩い下限
  if (!/^ops_[A-Za-z0-9+/=_-]{20,}$/.test(token)) {
    return { ok: false, error: 'invalid_format' }
  }
  return { ok: true, token }
}

export function normalizeOnePasswordServiceAccountToken(input: string): string | null {
  const result = normalizeOnePasswordServiceAccountTokenDetailed(input)
  return result.ok ? result.token : null
}

/**
 * 1Password Service Account トークンのフィンガープリント。
 *
 * トークン値の SHA-256 ハッシュ（base64・44 文字）を返し、管理 Credential の
 * identifier_hint に格納する。Service Account の ID はトークン値からオフラインで
 * 導出できない（SDK にも列挙 API がない）ため、Cloudflare API トークンと同様に
 * ハッシュで鍵単位の同一性を追い、認証情報の差し替え（＝ローテーション）の検知に使う。
 *
 * トークンは十分なエントロピーを持つランダム値のため、ハッシュから値を
 * 復元することはできない（spec-integration-1password.md §6.2）。
 * 入力の表記ゆれで値が変わらないよう、正規化してからハッシュする。
 * 正規化できないトークンは null を返す。
 */
export function onepasswordServiceAccountTokenFingerprint(input: string): string | null {
  const normalized = normalizeOnePasswordServiceAccountToken(input)
  if (!normalized) return null
  return createHash('sha256').update(normalized).digest('base64')
}

/**
 * トークンに含まれるサインインアドレスから、1Password Web アプリのアカウント URL を求める。
 *
 * トークンは `ops_` に続けて、`signInAddress` などを持つ JSON を base64 にしたもの
 * （https://developer.1password.com/docs/service-accounts/security/）。
 * 形式が変わって読み取れなくなっても接続やスキャンを止めないよう、読めなければ null を返す。
 */
export function onepasswordAccountUrlFromToken(input: string): string | null {
  const token = normalizeOnePasswordServiceAccountToken(input)
  if (!token) return null
  try {
    // Node.js の base64 は url-safe の文字も受け付ける
    const payload: unknown = JSON.parse(Buffer.from(token.slice('ops_'.length), 'base64').toString('utf8'))
    if (typeof payload !== 'object' || payload === null || !('signInAddress' in payload)) return null
    return typeof payload.signInAddress === 'string' ? normalizeOnePasswordAccountUrl(payload.signInAddress) : null
  } catch {
    return null
  }
}
