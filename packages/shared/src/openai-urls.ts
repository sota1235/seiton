/**
 * OpenAI Platform の URL。web（管理 Credential の config_url）と scanner
 * （スキャンで作成する Credential の config_url）の両方が書き込むため、ここに集約する。
 */

const OPENAI_PLATFORM_URL = 'https://platform.openai.com'

/** API キー一覧 */
export function openaiApiKeysUrl(): string {
  return `${OPENAI_PLATFORM_URL}/api-keys`
}

/** 組織の Admin API Key 一覧（Settings → Organization → Admin keys） */
export function openaiAdminKeysUrl(): string {
  return `${OPENAI_PLATFORM_URL}/settings/organization/admin-keys`
}
