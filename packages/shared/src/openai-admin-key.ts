/**
 * OpenAI の Admin API Key の正規化・検証と、キーの部分ヒントの導出・突き合わせ。
 *
 * 純粋関数のみで node 依存がないため、バレル（index.ts）から export し
 * クライアントコンポーネントからも import できる。
 */

/** 受け付ける Admin API Key の最大文字数。実際のキーは 200 文字弱だが、形式変更に備えて余裕を持たせる */
export const OPENAI_ADMIN_API_KEY_MAX_LENGTH = 512

export type OpenAIAdminApiKeyError = 'too_long' | 'invalid_format' | 'not_admin_key'

export type OpenAIAdminApiKeyResult =
  | { ok: true; key: string }
  | { ok: false; error: OpenAIAdminApiKeyError }

/** UI・ログに出す日本語メッセージ。値そのものは含めない */
export const OPENAI_ADMIN_API_KEY_ERROR_MESSAGES: Record<OpenAIAdminApiKeyError, string> = {
  too_long:
    'Admin API Key が長すぎます。OpenAI Platform で発行したキーをそのまま貼り付けてください',
  invalid_format:
    'Admin API Key の形式が正しくありません。OpenAI Platform で発行した「sk-admin-」で始まるキーをそのまま貼り付けてください',
  not_admin_key:
    '通常の API キー（sk-proj-… など）は使用できません。OpenAI Platform の Settings → Organization → Admin keys で発行した Admin API Key を貼り付けてください',
}

/** Admin API Key の形式。最短長は取り違え検出のための緩い下限 */
const ADMIN_API_KEY_PATTERN = /^sk-admin-[A-Za-z0-9_-]{20,}$/

/**
 * 通常の API キー（sk-proj-… / sk-svcacct-… / 旧形式の sk-…）。Admin API の認証には使えない。
 * sk-ant-（Anthropic のキー）は OpenAI のキーではないため、ここには含めず invalid_format にする
 */
const STANDARD_API_KEY_PATTERN = /^sk-(?!admin-|ant-)/

/**
 * OpenAI の Admin API Key を正規化し、形式を検証する。
 * 値の真正性（実際に有効なキーか）はここでは検証しない。
 */
export function normalizeOpenAIAdminApiKeyDetailed(input: string): OpenAIAdminApiKeyResult {
  const key = input.trim()
  if (key.length > OPENAI_ADMIN_API_KEY_MAX_LENGTH) return { ok: false, error: 'too_long' }
  if (STANDARD_API_KEY_PATTERN.test(key)) return { ok: false, error: 'not_admin_key' }
  if (!ADMIN_API_KEY_PATTERN.test(key)) return { ok: false, error: 'invalid_format' }
  return { ok: true, key }
}

/**
 * 預かった Admin API Key の部分ヒント（`sk-admin-...wxyz`）を導出する。
 * 管理 Credential の identifier_hint に格納し、差し替え（ローテーション）の検知と、
 * スキャンで列挙された自分自身との突き合わせに使う。形式を満たさない値は null を返す。
 */
export function openaiPartialKeyHint(input: string): string | null {
  const normalized = normalizeOpenAIAdminApiKeyDetailed(input)
  return normalized.ok ? `sk-admin-...${normalized.key.slice(-4)}` : null
}

/** identity_credentials.identifier_hint の上限（DB カラム長と一致させること） */
const IDENTIFIER_HINT_MAX_LENGTH = 50

/**
 * API が返す伏せ字入りの値（redacted_value）を identifier_hint 用に整形する。
 * 伏せ字の表記（`sk-abc...def` / `sk-proj-****wxyz`）と長さは保証されていないため、
 * 伏せ字の並びを `...` に畳む。伏せ字のない値はキーそのものかもしれないため、保存せず null にする
 */
export function openaiRedactedValueToHint(redactedValue: string | null | undefined): string | null {
  const hint = redactedValue?.trim().replace(/(?:\*+|…|\.{2,})+/g, '...') ?? ''
  return hint.includes('...') ? hint.slice(0, IDENTIFIER_HINT_MAX_LENGTH) : null
}

/** 突き合わせに使う末尾の最短文字数。これより短いと別のキーと一致し得る */
const MIN_HINT_SUFFIX_LENGTH = 3

function parseHint(hint: string): { prefix: string; suffix: string } | null {
  const parts = hint.split('...')
  if (parts.length !== 2) return null
  const [prefix, suffix] = parts as [string, string]
  return suffix.length >= MIN_HINT_SUFFIX_LENGTH ? { prefix, suffix } : null
}

/**
 * 2 つの部分ヒントが同じキーを指し得るか。
 *
 * 見せる文字数は、OpenAI の API・画面・seiton の導出（openaiPartialKeyHint）で異なり得る。
 * 完全一致では同じキーを二重登録してしまうため、先頭と末尾の見えている範囲が矛盾しないかで比べる
 */
export function openaiKeyHintsMatch(a: string, b: string): boolean {
  if (a === b) return true
  const left = parseHint(a)
  const right = parseHint(b)
  if (!left || !right) return false
  return (
    (left.prefix.startsWith(right.prefix) || right.prefix.startsWith(left.prefix)) &&
    (left.suffix.endsWith(right.suffix) || right.suffix.endsWith(left.suffix))
  )
}
