/**
 * Anthropic の Workload Identity Federation で使う ID の検証（docs/specs/spec-anthropic-keyless.md）。
 *
 * どちらも秘密ではないが、キーの値を誤って貼り付けることがあるため、
 * エラーメッセージに入力した値を含めない。
 */

/** Anthropic の組織 ID（UUID）の長さ */
export const ANTHROPIC_ORGANIZATION_ID_LENGTH = 36
/** ルール ID の最大長。実際は 30 文字前後だが、将来の形式変更に備えて余裕を持たせる */
export const ANTHROPIC_FEDERATION_RULE_ID_MAX_LENGTH = 100

export const ANTHROPIC_ORGANIZATION_ID_ERROR_MESSAGE =
  'Organization ID の形式が正しくありません。Claude Console に表示される Anthropic の組織の ID（例: 12345678-90ab-cdef-1234-567890abcdef）を入力してください'
export const ANTHROPIC_FEDERATION_RULE_ID_ERROR_MESSAGE =
  'ルール ID の形式が正しくありません。Claude Console で作成したルールの「fdrl_」で始まる ID を入力してください'

const ORGANIZATION_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const FEDERATION_RULE_ID_PATTERN = /^fdrl_[A-Za-z0-9_-]+$/

/** 形式が不正なら null。credentials DB から読んだ値にも使うため unknown で受ける */
export function normalizeAnthropicOrganizationId(input: unknown): string | null {
  if (typeof input !== 'string') return null
  const id = input.trim().toLowerCase()
  return ORGANIZATION_ID_PATTERN.test(id) ? id : null
}

/** 形式が不正なら null */
export function normalizeAnthropicFederationRuleId(input: unknown): string | null {
  if (typeof input !== 'string') return null
  const id = input.trim()
  if (id.length > ANTHROPIC_FEDERATION_RULE_ID_MAX_LENGTH) return null
  return FEDERATION_RULE_ID_PATTERN.test(id) ? id : null
}

/** ID トークンの宛先。ルールの audience にも同じ値を設定してもらう */
export const ANTHROPIC_IDENTITY_TOKEN_AUDIENCE = 'https://api.anthropic.com'
/** テナント SA の ID トークンの発行元 */
export const GOOGLE_IDENTITY_TOKEN_ISSUER = 'https://accounts.google.com'
