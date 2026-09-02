/**
 * Claude Console（Anthropic）の URL 組み立て。
 *
 * web（管理 Credential の config_url）と scanner（スキャンで作成する Credential の
 * config_url）の両方が書き込むため、文字列を各所にインラインで持たずここに集約する。
 * 純粋関数のみでクライアントコンポーネントからも import できる。
 */

export const ANTHROPIC_CONSOLE_URL = 'https://console.anthropic.com'

/** 組織の API キー一覧（Settings → API keys） */
export function anthropicApiKeysUrl(): string {
  return `${ANTHROPIC_CONSOLE_URL}/settings/keys`
}

/** 組織の Admin API Key 一覧（Settings → Admin keys） */
export function anthropicAdminKeysUrl(): string {
  return `${ANTHROPIC_CONSOLE_URL}/settings/admin-keys`
}
