/**
 * API トークン（CLI 等が Authorization ヘッダで送る Personal Access Token）の共通定義。
 * 仕様は docs/specs/spec-cli.md §5.1
 */

/** 固定プレフィックス。シークレットスキャナに登録でき、他の Bearer 値とも区別できる */
export const API_TOKEN_PREFIX = 'seiton_pat_'

/** `write` は `read` を含む */
export const API_TOKEN_SCOPES = ['read', 'write'] as const
export type ApiTokenScope = (typeof API_TOKEN_SCOPES)[number]

export const API_TOKEN_NAME_MAX_LENGTH = 100
export const API_TOKEN_DEFAULT_EXPIRES_IN_DAYS = 90
export const API_TOKEN_MAX_EXPIRES_IN_DAYS = 365
/** 1 ユーザーが同時に持てる有効なトークンの数（放置トークンの増殖防止） */
export const API_TOKEN_MAX_ACTIVE_PER_USER = 10

/** トークンが使えない理由。API の 401 / 403 レスポンスの `code` に入る */
export type ApiTokenErrorCode =
  | 'TOKEN_INVALID'
  | 'TOKEN_EXPIRED'
  | 'TOKEN_REVOKED'
  | 'TOKEN_SCOPE'
  | 'TOKEN_NOT_ALLOWED'

/** 32 バイトの乱数を base64url にすると 43 文字になる */
const API_TOKEN_PATTERN = new RegExp(`^${API_TOKEN_PREFIX}[A-Za-z0-9_-]{43}$`)

export function isApiTokenFormat(value: string): boolean {
  return API_TOKEN_PATTERN.test(value)
}

/**
 * Authorization ヘッダから API トークンを取り出す。
 * API トークンのプレフィックスを持たない値（未指定・他の用途の Bearer）は null。
 * 形式や有効性は検査しない（プレフィックスがあれば API トークンのつもりとみなし、認証側で弾く）
 */
export function parseApiTokenHeader(authorization: string | null | undefined): string | null {
  const match = /^Bearer +(\S+)$/i.exec(authorization ?? '')
  const value = match?.[1]
  return value?.startsWith(API_TOKEN_PREFIX) ? value : null
}
