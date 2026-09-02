/**
 * Anthropic Admin API Key の正規化・検証と、Claude Console と同じ形式の部分ヒント導出。
 *
 * 純粋関数のみで node 依存がないため、バレル（index.ts）から export し
 * クライアントコンポーネントからも import できる。
 */

/**
 * 受け付ける Admin API Key の最大文字数。API のバリデーション（Zod）でも同じ値を使う。
 * 実際のキーは 100 文字強だが、将来の形式変更に備えて余裕を持たせる。
 */
export const ANTHROPIC_ADMIN_API_KEY_MAX_LENGTH = 256

export type AnthropicAdminApiKeyError = 'too_long' | 'invalid_format' | 'not_admin_key'

export type AnthropicAdminApiKeyResult =
  | { ok: true; key: string }
  | { ok: false; error: AnthropicAdminApiKeyError }

/** UI・ログに出す日本語メッセージ。値そのものは含めない */
export const ANTHROPIC_ADMIN_API_KEY_ERROR_MESSAGES: Record<AnthropicAdminApiKeyError, string> = {
  too_long:
    'Admin API Key が長すぎます。Claude Console で発行したキーをそのまま貼り付けてください',
  invalid_format:
    'Admin API Key の形式が正しくありません。Claude Console で発行した「sk-ant-admin」で始まるキーをそのまま貼り付けてください',
  not_admin_key:
    '通常の API キー（sk-ant-api…）は使用できません。Claude Console の Settings → Admin keys で発行した Admin API Key を貼り付けてください',
}

/** Admin API Key の形式（例: sk-ant-admin01-…）。最短長は取り違え検出のための緩い下限 */
const ADMIN_API_KEY_PATTERN = /^sk-ant-admin\d{2}-[A-Za-z0-9_-]{20,}$/

/** 通常の API キー（例: sk-ant-api03-…）。Admin API の認証には使えないため保存前に弾く */
const STANDARD_API_KEY_PATTERN = /^sk-ant-api\d{2}-/

/** キー種別を問わないプレフィックス（sk-ant-<kind><2 桁>-）。部分ヒントの導出に使う */
const ANY_KEY_PREFIX_PATTERN = /^sk-ant-[a-z]+\d{2}-/

/**
 * Anthropic の Admin API Key を正規化し、形式を検証する。
 *
 * コピー & ペーストで混入しがちな前後の空白・改行を落とした上で、
 * プレフィックス（`sk-ant-admin`）と文字種・長さを検証する。
 * 値の真正性（実際に有効なキーか）はここでは検証しない。
 */
export function normalizeAnthropicAdminApiKeyDetailed(input: string): AnthropicAdminApiKeyResult {
  const key = input.trim()
  if (key.length > ANTHROPIC_ADMIN_API_KEY_MAX_LENGTH) return { ok: false, error: 'too_long' }
  // 通常の API キーを貼り付けても保存には成功してしまい、スキャン実行時（401）まで
  // 問題が表面化しないため、保存前に区別して弾く
  if (STANDARD_API_KEY_PATTERN.test(key)) return { ok: false, error: 'not_admin_key' }
  if (!ADMIN_API_KEY_PATTERN.test(key)) return { ok: false, error: 'invalid_format' }
  return { ok: true, key }
}

export function normalizeAnthropicAdminApiKey(input: string): string | null {
  const result = normalizeAnthropicAdminApiKeyDetailed(input)
  return result.ok ? result.key : null
}

/**
 * Claude Console が表示するのと同じ形式の部分ヒント（`sk-ant-admin01-abc...wxyz`）を導出する。
 *
 * Admin API には Admin API Key 自身を列挙する API がないため、預かったキーの識別子は
 * 値から導出するしかない。Anthropic 自身が API キーの `partial_key_hint` として
 * 「プレフィックス + 先頭 3 文字 + 末尾 4 文字」を公開しているので、同じ規約に揃える
 * （Console の表示と突き合わせられる。露出する文字数は Anthropic の表示と同じ）。
 * 管理 Credential の identifier_hint に格納し、差し替え（ローテーション）の検知にも使う。
 * 形式を満たさない値は null を返す。
 */
export function anthropicPartialKeyHint(input: string): string | null {
  const key = input.trim()
  const prefix = ANY_KEY_PREFIX_PATTERN.exec(key)
  if (!prefix) return null
  const visibleHead = prefix[0].length + 3
  // 先頭と末尾が重なるほど短い値はキーではない
  if (key.length < visibleHead + 4 + 8) return null
  return `${key.slice(0, visibleHead)}...${key.slice(-4)}`
}
