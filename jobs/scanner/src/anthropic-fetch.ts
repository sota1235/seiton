import type { AnthropicAuth } from './anthropic-auth'
import { fetchJsonWithTimeout } from './external-api'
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
  auth: AnthropicAuth,
  path: string,
  searchParams?: Record<string, string>,
): Promise<T> {
  const url = new URL(`${ANTHROPIC_API_BASE}${path}`)
  for (const [key, value] of Object.entries(searchParams ?? {})) {
    url.searchParams.set(key, value)
  }

  // JSON でないレスポンス（ゲートウェイエラー等）は body が null になり、下の status 判定に任せる
  const { response, body } = await fetchJsonWithTimeout(url, {
    headers: {
      ...(await auth()),
      'anthropic-version': ANTHROPIC_VERSION,
      accept: 'application/json',
    },
  })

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

/** 1 ページの取得件数（API の上限）。レスポンスはメタデータのみで小さいため最大にして往復を減らす */
const PAGE_SIZE = '1000'

/** ページ数の上限（PAGE_SIZE × MAX_PAGES 件まで）。超えた場合は途中までの結果を返さず throw する */
const MAX_PAGES = 100

/**
 * after_id カーソルの一覧系エンドポイントを最後まで読む（全一覧系で共通）。
 *
 * NOTE: 上限に達した・has_more なのに last_id が無い、といった「全件読めなかった」場合は
 * 途中までの配列を返さず throw する。呼び出し側は空配列や部分的な配列を「全件」として扱うため、
 * 黙って切り詰めると一覧に居たキーが消失として誤記録される（呼び出し側で握りつぶすかどうかを決める）
 */
async function listAll<T>(
  auth: AnthropicAuth,
  path: string,
  extraParams: Record<string, string> = {},
): Promise<T[]> {
  const results: T[] = []
  let afterId: string | null = null

  for (let page = 1; page <= MAX_PAGES; page++) {
    const params: Record<string, string> = { ...extraParams, limit: PAGE_SIZE }
    if (afterId) params['after_id'] = afterId

    const body: AnthropicListResponse<T> = await anthropicGet(auth, path, params)
    results.push(...(body.data ?? []))

    if (!body.has_more) return results
    if (!body.last_id) {
      throw new Error(`Anthropic Admin API returned has_more without last_id for ${path}; cannot continue paging`)
    }
    afterId = body.last_id
  }

  throw new Error(`Anthropic Admin API listing for ${path} exceeded ${MAX_PAGES} pages; refusing to return a partial list`)
}

/**
 * 組織の API キーを列挙する（GET /v1/organizations/api_keys）。
 *
 * レスポンスにキーの値は含まれない（部分ヒントと状態のみ）。無効化・アーカイブ済みの
 * キーも含めて全件返す（status で絞らない。発行元の状態をそのまま issuer_status に同期するため）。
 *
 * NOTE: エラーを握りつぶさず throw する。この一覧は「発行元に居なかった」判定の分母になるため、
 * 取得失敗や途中までの取得を「全件」として返すと同期中の Credential に消失が誤記録される。
 */
export async function fetchOrganizationApiKeys(auth: AnthropicAuth): Promise<DiscoveredAnthropicApiKey[]> {
  const rows = await listAll<{
    id?: string
    name?: string | null
    partial_key_hint?: string | null
    status?: string | null
    workspace_id?: string | null
    created_at?: string | null
    created_by?: { id?: string | null; type?: string | null } | null
  }>(auth, '/v1/organizations/api_keys')

  const results: DiscoveredAnthropicApiKey[] = []
  for (const key of rows) {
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
  return results
}

/**
 * ワークスペース ID → 名前の対応を取得する（GET /v1/organizations/workspaces）。
 *
 * API キーはワークスペースに属するため、名前が分かると棚卸しで用途を推測しやすい。
 * 表示の補助にしか使わないため、取得失敗は「不明」として null を返す（スキャン全体は継続する。
 * 呼び出し側は既存の名前を維持する）。空の Map と区別するため、失敗を空で表現しない
 */
export async function fetchWorkspaceNames(auth: AnthropicAuth): Promise<Map<string, string> | null> {
  try {
    const rows = await listAll<{ id?: string; name?: string | null }>(auth, '/v1/organizations/workspaces', {
      include_archived: 'true',
    })
    const names = new Map<string, string>()
    for (const workspace of rows) {
      if (workspace.id && workspace.name) names.set(workspace.id, workspace.name)
    }
    return names
  } catch (err) {
    logScannerError('fetching Anthropic workspaces', err)
    return null
  }
}
