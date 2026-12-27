import { createHash } from 'node:crypto'

// NOTE: このモジュールは node:crypto に依存するため、クライアントからも import される
// バレル（index.ts）には含めず、`@seiton/shared/devin-api-key` として
// サーバーサイドからのみ import すること。

/**
 * 受け付ける API キーの最大文字数。Devin は長さを公開していないため、
 * 将来の形式変更も見込んで余裕を持たせる。
 */
export const DEVIN_API_KEY_MAX_LENGTH = 512

/** Organization ID の最大文字数 */
export const DEVIN_ORGANIZATION_ID_MAX_LENGTH = 100

export type DevinApiKeyError = 'too_long' | 'invalid_format' | 'legacy_key'

export type DevinApiKeyResult = { ok: true; key: string } | { ok: false; error: DevinApiKeyError }

/** UI・ログに出す日本語メッセージ。値そのものは含めない */
export const DEVIN_API_KEY_ERROR_MESSAGES: Record<DevinApiKeyError, string> = {
  too_long: 'API キーが長すぎます。Devin で発行したキーをそのまま貼り付けてください',
  invalid_format:
    'API キーの形式が正しくありません。Devin で発行した「cog_」で始まるキーをそのまま貼り付けてください',
  legacy_key:
    '旧形式の API キー（apk_…）は使用できません。Devin の Settings → Devin API で service user を作成し、発行されたキーを貼り付けてください',
}

export const DEVIN_ORGANIZATION_ID_ERROR_MESSAGE =
  'Organization ID の形式が正しくありません。Devin の Settings → Devin API に表示される「org-」で始まる ID を入力してください'

/**
 * Devin の API キー（service user のキーまたは Personal Access Token）を正規化し、形式を検証する。
 *
 * 公開されている仕様は接頭辞（`cog_`）だけなので、それ以降は空白・制御文字を含まない
 * ASCII であることと、取り違え検出のための緩い最短長だけを確かめる。
 */
export function normalizeDevinApiKeyDetailed(input: string): DevinApiKeyResult {
  const key = input.trim()
  if (key.length > DEVIN_API_KEY_MAX_LENGTH) return { ok: false, error: 'too_long' }
  // 旧形式のキー（apk_ / apk_user_）は v3 API で使えない。保存前に弾かないと、
  // スキャンを実行するまで問題が表面化しない
  if (key.startsWith('apk_')) return { ok: false, error: 'legacy_key' }
  if (!/^cog_[\x21-\x7e]{16,}$/.test(key)) return { ok: false, error: 'invalid_format' }
  return { ok: true, key }
}

/** Organization ID（例: org-abc123def456）を正規化・検証する。不正な形式は null */
export function normalizeDevinOrganizationId(input: string): string | null {
  const id = input.trim()
  if (id.length > DEVIN_ORGANIZATION_ID_MAX_LENGTH) return null
  return /^org-[A-Za-z0-9_-]+$/.test(id) ? id : null
}

/**
 * API キーのフィンガープリント（SHA-256・base64・44 文字）。
 *
 * キーの ID は値から導出できないため、Cloudflare と同じくハッシュを管理 Credential の
 * identifier_hint に格納し、差し替え（ローテーション）の検知に使う。
 * 正規化できないキーは null を返す。
 */
export function devinApiKeyFingerprint(input: string): string | null {
  const normalized = normalizeDevinApiKeyDetailed(input)
  if (!normalized.ok) return null
  return createHash('sha256').update(normalized.key).digest('base64')
}
