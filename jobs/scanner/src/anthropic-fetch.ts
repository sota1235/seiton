import { logScannerError } from './scanner-error'

const ANTHROPIC_API_BASE = 'https://api.anthropic.com'
const ANTHROPIC_VERSION = '2023-06-01'

/**
 * Anthropic Admin API のエラー。status を持たせることで classifyScannerError が
 * HTTP ステータスコードとして分類できるようにする（401/403 は認証・権限エラー扱い）。
 */
export class AnthropicApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message)
    this.name = 'AnthropicApiError'
  }
}

/** 一覧系エンドポイント共通のページング形式（after_id カーソル） */
type AnthropicListResponse<T> = {
  data?: T[]
  has_more?: boolean
  first_id?: string | null
  last_id?: string | null
}

type AnthropicErrorResponse = {
  error?: { type?: string; message?: string }
}

export type DiscoveredAnthropicApiKey = {
  /** Anthropic 側の ID（例: apikey_01Rj2N8SVvo6BePZj99NhmiT）。issuer_credential_id に格納する */
  apiKeyId: string
  name: string | null
  /** Console と同じ部分ヒント（例: sk-ant-api03-R2D...igAA）。identifier_hint に格納する */
  partialKeyHint: string | null
  /** active | inactive | archived。issuer_status にそのまま格納する */
  status: string | null
  workspaceId: string | null
  createdAt: string | null
  createdByUserId: string | null
}

async function anthropicGet<T>(
  adminApiKey: string,
  path: string,
  searchParams?: Record<string, string>,
): Promise<T> {
  const url = new URL(`${ANTHROPIC_API_BASE}${path}`)
  for (const [key, value] of Object.entries(searchParams ?? {})) {
    url.searchParams.set(key, value)
  }

  const response = await fetch(url, {
    headers: {
      'x-api-key': adminApiKey,
      'anthropic-version': ANTHROPIC_VERSION,
      accept: 'application/json',
    },
  })

  let body: unknown = null
  try {
    body = await response.json()
  } catch {
    // JSON でないレスポンス（ゲートウェイエラー等）は下の status 判定に任せる
  }

  if (!response.ok) {
    const apiError = (body as AnthropicErrorResponse | null)?.error
    const detail = [apiError?.type, apiError?.message].filter(Boolean).join(': ')
    throw new AnthropicApiError(
      `Anthropic Admin API error (${response.status}) for ${path}${detail ? `: ${detail}` : ''}`,
      response.status,
    )
  }

  return body as T
}

/** 1 ページの取得件数（API の上限は 1000。障害時の影響範囲を抑えるため控えめにする） */
const PAGE_SIZE = '100'

// キー数の異常時にも無限ループしないよう、ページングの上限を設ける
const MAX_PAGES = 200

/**
 * 組織の API キーを列挙する（GET /v1/organizations/api_keys）。
 *
 * レスポンスにキーの値は含まれない（部分ヒントと状態のみ）。無効化・アーカイブ済みの
 * キーも含めて全件返す（status で絞らない。発行元の状態をそのまま issuer_status に同期するため）。
 *
 * NOTE: エラーを握りつぶさず throw する。この一覧は「発行元に居なかった」判定の分母になるため、
 * 取得失敗を「0 件」として返すと同期中の Credential すべてに消失が誤記録される。
 */
export async function fetchOrganizationApiKeys(adminApiKey: string): Promise<DiscoveredAnthropicApiKey[]> {
  const results: DiscoveredAnthropicApiKey[] = []
  let afterId: string | null = null

  for (let page = 1; page <= MAX_PAGES; page++) {
    const params: Record<string, string> = { limit: PAGE_SIZE }
    if (afterId) params['after_id'] = afterId

    const body: AnthropicListResponse<{
      id?: string
      name?: string | null
      partial_key_hint?: string | null
      status?: string | null
      workspace_id?: string | null
      created_at?: string | null
      created_by?: { id?: string | null; type?: string | null } | null
    }> = await anthropicGet(adminApiKey, '/v1/organizations/api_keys', params)

    for (const key of body.data ?? []) {
      if (!key.id) continue
      results.push({
        apiKeyId: key.id,
        name: key.name ?? null,
        partialKeyHint: key.partial_key_hint ?? null,
        status: key.status ?? null,
        workspaceId: key.workspace_id ?? null,
        createdAt: key.created_at ?? null,
        createdByUserId: key.created_by?.id ?? null,
      })
    }

    if (!body.has_more || !body.last_id) break
    afterId = body.last_id
  }

  return results
}

/**
 * ワークスペース ID → 名前の対応を取得する（GET /v1/organizations/workspaces）。
 *
 * API キーはワークスペースに属するため、名前が分かると棚卸しで用途を推測しやすい。
 * 表示の補助にしか使わないため、取得失敗はログに記録して空の Map を返す
 * （スキャン全体は継続する。呼び出し側は名前なしで登録する）。
 */
export async function fetchWorkspaceNames(
  adminApiKey: string,
  /** 取得失敗を呼び出し側へ通知する（警告として記録する根拠） */
  onFailure?: () => void,
): Promise<Map<string, string>> {
  const names = new Map<string, string>()
  try {
    let afterId: string | null = null
    for (let page = 1; page <= MAX_PAGES; page++) {
      const params: Record<string, string> = { limit: PAGE_SIZE, include_archived: 'true' }
      if (afterId) params['after_id'] = afterId

      const body: AnthropicListResponse<{ id?: string; name?: string | null }> = await anthropicGet(
        adminApiKey,
        '/v1/organizations/workspaces',
        params,
      )
      for (const workspace of body.data ?? []) {
        if (workspace.id && workspace.name) names.set(workspace.id, workspace.name)
      }
      if (!body.has_more || !body.last_id) break
      afterId = body.last_id
    }
  } catch (err) {
    logScannerError('fetching Anthropic workspaces', err)
    onFailure?.()
  }
  return names
}
