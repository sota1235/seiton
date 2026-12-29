/**
 * API トークン（CLI 等が Authorization ヘッダで送る Personal Access Token）の共通定義。
 * 仕様は docs/specs/spec-cli.md §5.1
 */

/** 画面で発行する API トークン。固定プレフィックスは、シークレットスキャナに登録でき、他の Bearer 値とも区別できる */
export const API_TOKEN_PREFIX = 'seiton_pat_'
/** CLI のブラウザログインで発行する、短命なアクセストークン（§5.6） */
export const CLI_ACCESS_TOKEN_PREFIX = 'seiton_at_'
/** アクセストークンを更新するためのリフレッシュトークン。API の呼び出しには使えない */
export const CLI_REFRESH_TOKEN_PREFIX = 'seiton_rt_'

/** CLI のブラウザログインで選べるスコープ。`write` は `read` を含む */
export const CLI_LOGIN_SCOPES = ['read', 'write'] as const
/** `leak_import` は CI 用。漏洩したキーの取り込みだけができ、読み取りもできない（docs/specs/spec-leak-matching.md §6） */
export const API_TOKEN_SCOPES = [...CLI_LOGIN_SCOPES, 'leak_import'] as const
export type ApiTokenScope = (typeof API_TOKEN_SCOPES)[number]

export const API_TOKEN_NAME_MAX_LENGTH = 100
export const API_TOKEN_DEFAULT_EXPIRES_IN_DAYS = 90
export const API_TOKEN_MAX_EXPIRES_IN_DAYS = 365
/** 1 ユーザーが同時に持てる有効なトークンの数（放置トークンの増殖防止） */
export const API_TOKEN_MAX_ACTIVE_PER_USER = 10

/** API トークンの一覧に並ぶもの。`cli` は CLI のブラウザログイン */
export type ApiTokenKind = 'personal' | 'cli'

/** 人の操作によらずに失効した理由。`refresh_token_reuse` は、使用済みのリフレッシュトークンが使われた（盗難の疑い） */
export type ApiTokenRevokedReason = 'refresh_token_reuse'

/** トークンが使えない理由。API の 401 / 403 レスポンスの `code` に入る */
export type ApiTokenErrorCode =
  | 'TOKEN_INVALID'
  | 'TOKEN_EXPIRED'
  | 'TOKEN_REVOKED'
  | 'TOKEN_REUSED'
  | 'TOKEN_SCOPE'
  | 'TOKEN_NOT_ALLOWED'

/** 32 バイトの乱数を base64url にすると 43 文字になる */
const API_TOKEN_PATTERN = new RegExp(`^${API_TOKEN_PREFIX}[A-Za-z0-9_-]{43}$`)
const CLI_ACCESS_TOKEN_PATTERN = new RegExp(`^${CLI_ACCESS_TOKEN_PREFIX}[A-Za-z0-9_-]{43}$`)

/** 画面で発行した API トークンの形式か */
export function isApiTokenFormat(value: string): boolean {
  return API_TOKEN_PATTERN.test(value)
}

/** API の呼び出しに使えるトークン（API トークンか、CLI のアクセストークン）の形式か */
export function isBearerTokenFormat(value: string): boolean {
  return isApiTokenFormat(value) || CLI_ACCESS_TOKEN_PATTERN.test(value)
}

/**
 * Authorization ヘッダから API トークン（CLI のアクセストークンを含む）を取り出す。
 * API トークンのプレフィックスを持たない値（未指定・他の用途の Bearer）は null。
 * 形式や有効性は検査しない（プレフィックスがあれば API トークンのつもりとみなし、認証側で弾く）
 */
export function parseApiTokenHeader(authorization: string | null | undefined): string | null {
  const match = /^Bearer +(\S+)$/i.exec(authorization ?? '')
  const value = match?.[1]
  const isToken = value?.startsWith(API_TOKEN_PREFIX) || value?.startsWith(CLI_ACCESS_TOKEN_PREFIX)
  return value && isToken ? value : null
}
