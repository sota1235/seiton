/**
 * 1Password インテグレーションの非秘密ユーティリティ。
 *
 * 同期タグの正規化・照合と、1Password Web アプリの URL 組み立てを集約する
 * （spec-integration-1password.md §4.3 / §5.5）。URL は web（管理 Credential の
 * config_url）と scanner（Location の config_url）の両方が書き込むため、
 * 文字列を各所にインラインで持たずここに集約する（形式変更時の乖離防止）。
 * 純粋関数のみでクライアントコンポーネントからも import できる。
 */

/** 同期タグの既定値。接続フォームで変更できる */
export const ONEPASSWORD_DEFAULT_SYNC_TAG = 'seiton'

/** 同期タグの最大文字数（integrations.config の Zod バリデーションでも同じ値を使う） */
export const ONEPASSWORD_SYNC_TAG_MAX_LENGTH = 100

/** アカウント URL の最大文字数（URL カラムの一般的な上限に合わせる） */
export const ONEPASSWORD_ACCOUNT_URL_MAX_LENGTH = 2048

export const ONEPASSWORD_SYNC_TAG_ERROR_MESSAGE =
  '同期タグは 1〜100 文字で入力してください'

export const ONEPASSWORD_ACCOUNT_URL_ERROR_MESSAGE =
  'アカウント URL の形式が正しくありません。1Password Web アプリの URL（例: https://my.1password.com）を入力してください'

/**
 * 同期タグを正規化する。前後の空白を落とし、空・長すぎる値は null。
 * 大文字小文字は保持する（照合側で無視する。§4.3）
 */
export function normalizeOnePasswordSyncTag(input: string): string | null {
  const tag = input.trim()
  if (tag.length === 0 || tag.length > ONEPASSWORD_SYNC_TAG_MAX_LENGTH) return null
  return tag
}

/**
 * アイテムのタグ一覧が同期タグに一致するか判定する。
 * 1Password のタグ運用の実態（表記ゆれ）に合わせ、大文字小文字は区別しない完全一致
 */
export function onepasswordTagMatches(itemTags: readonly string[], syncTag: string): boolean {
  const target = syncTag.trim().toLowerCase()
  if (target.length === 0) return false
  return itemTags.some((tag) => tag.trim().toLowerCase() === target)
}

/**
 * 1Password Web アプリのアカウント URL を正規化する。
 *
 * スキーム省略（`my.1password.com`）は https として解釈し、パス・クエリを落として
 * オリジンのみを返す。https 以外・URL として不正な値は null。
 */
export function normalizeOnePasswordAccountUrl(input: string): string | null {
  const raw = input.trim()
  if (raw.length === 0 || raw.length > ONEPASSWORD_ACCOUNT_URL_MAX_LENGTH) return null

  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`
  let url: URL
  try {
    url = new URL(withScheme)
  } catch {
    return null
  }
  if (url.protocol !== 'https:') return null
  if (!url.hostname.includes('.')) return null
  return url.origin
}

/** Vault 内アイテムのページ（1Password Web アプリ） */
export function onepasswordVaultItemUrl(
  accountUrl: string,
  vaultId: string,
  itemId: string,
): string {
  return `${accountUrl}/vaults/${encodeURIComponent(vaultId)}/allitems/${encodeURIComponent(itemId)}`
}

/** Service Account の管理ページ（Developer → Infrastructure Secrets Management） */
export function onepasswordServiceAccountsUrl(accountUrl: string): string {
  return `${accountUrl}/developer/infrastructure/serviceaccounts`
}
