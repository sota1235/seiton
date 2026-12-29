import { openaiRedactedValueToHint } from '@seiton/shared'
import { fetchJsonWithTimeout, type JsonResponse } from './external-api'

const OPENAI_API_BASE = 'https://api.openai.com/v1'

/**
 * OpenAI Admin API のエラー。status を持たせることで classifyScannerError が
 * HTTP ステータスコードとして分類できるようにする。
 */
export class OpenAIApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message)
    this.name = 'OpenAIApiError'
  }
}

/** 一覧系エンドポイント共通のページング形式（after カーソル） */
type OpenAIListResponse<T> = {
  data?: T[]
  has_more?: boolean
  last_id?: string | null
}

type OpenAIErrorResponse = {
  error?: { type?: string | null; code?: string | null; message?: string }
}

export type OpenAIProject = { id: string; name: string | null }

export type DiscoveredOpenAIKey = {
  /** OpenAI 側の ID（例: key_abc）。issuer_credential_id に格納する */
  keyId: string
  name: string | null
  /** 伏せ字入りの値（例: sk-proj-...wxyz）。identifier_hint に格納する */
  hint: string | null
  createdAt: Date | null
  expiresAt: Date | null
  lastUsedAt: Date | null
  ownerType: string | null
  ownerId: string | null
  ownerName: string | null
}

export type DiscoveredOpenAIProjectKey = DiscoveredOpenAIKey & {
  /** active | inactive（期限切れ・無効化・失効）。issuer_status にそのまま格納する */
  status: string | null
  /** キーの所有者が今もプロジェクトにアクセスできるか（active | inactive） */
  ownerProjectAccess: string | null
}

type RawOwner = { id?: string | null; name?: string | null }

type RawKey = {
  id?: string
  name?: string | null
  redacted_value?: string | null
  created_at?: number | null
  expires_at?: number | null
  last_used_at?: number | null
}

/** 429 / 5xx のときに送り直す回数と、1 回の待ち時間の上限 */
const MAX_RETRIES = 4
const MAX_RETRY_DELAY_MS = 30_000

/** 次に送るまでの待ち時間。Retry-After（秒）があれば従い、なければ 1, 2, 4... 秒と延ばす */
function retryDelayMs(response: Response, attempt: number): number {
  const retryAfter = Number(response.headers.get('retry-after') ?? NaN)
  const delay = retryAfter > 0 ? retryAfter * 1000 : 1000 * 2 ** attempt
  return Math.min(delay, MAX_RETRY_DELAY_MS)
}

/**
 * プロジェクトの数だけリクエストを送るため、管理 API のレート制限（429）に当たり得る。
 * すぐ諦めると毎回同じプロジェクトを取りこぼすので、間隔を空けて送り直す
 */
async function fetchWithRetry(url: URL, init: RequestInit): Promise<JsonResponse> {
  for (let attempt = 0; ; attempt++) {
    const result = await fetchJsonWithTimeout(url, init)
    const retryable = result.response.status === 429 || result.response.status >= 500
    if (!retryable || attempt >= MAX_RETRIES) return result
    await new Promise((resolve) => setTimeout(resolve, retryDelayMs(result.response, attempt)))
  }
}

async function openaiGet<T>(adminApiKey: string, path: string, searchParams: Record<string, string>): Promise<T> {
  const url = new URL(`${OPENAI_API_BASE}${path}`)
  for (const [key, value] of Object.entries(searchParams)) {
    url.searchParams.set(key, value)
  }

  const { response, body, bodyError } = await fetchWithRetry(url, {
    headers: { authorization: `Bearer ${adminApiKey}`, accept: 'application/json' },
  })

  // エラー応答は JSON とは限らない（ゲートウェイエラー等）ため、下の status 判定に任せる。
  // 成功応答を読めないまま続けると 0 件と誤認するため、こちらは失敗にする
  if (response.ok && bodyError !== undefined) throw bodyError

  if (!response.ok) {
    const apiError = (body as OpenAIErrorResponse | null)?.error
    const detail = [apiError?.code ?? apiError?.type, apiError?.message].filter(Boolean).join(': ')
    throw new OpenAIApiError(
      `OpenAI Admin API error (${response.status}) for ${path}${detail ? `: ${detail}` : ''}`,
      response.status,
    )
  }

  return body as T
}

/** 1 ページの取得件数（API の上限） */
const PAGE_SIZE = '100'

/** ページ数の上限。超えた場合は途中までの結果を返さず throw する */
const MAX_PAGES = 200

/**
 * after カーソルの一覧系エンドポイントを最後まで読む。
 *
 * NOTE: 全件読めなかった場合は途中までの配列を返さず throw する。呼び出し側は結果を「全件」として
 * 扱うため、黙って切り詰めると一覧に居たキーが消失として誤記録される
 */
async function listAll<T extends { id?: string }>(
  adminApiKey: string,
  path: string,
  extraParams: Record<string, string> = {},
): Promise<T[]> {
  const results: T[] = []
  let after: string | null = null

  for (let page = 1; page <= MAX_PAGES; page++) {
    const params: Record<string, string> = { ...extraParams, limit: PAGE_SIZE }
    if (after) params['after'] = after

    const body: OpenAIListResponse<T> = await openaiGet(adminApiKey, path, params)
    if (!Array.isArray(body?.data)) {
      throw new Error(`OpenAI Admin API returned an unexpected response for ${path}`)
    }
    results.push(...body.data)

    if (!body.has_more) return results
    const next: string | null = body.last_id ?? body.data.at(-1)?.id ?? null
    if (!next || next === after) {
      throw new Error(`OpenAI Admin API returned has_more without a new cursor for ${path}; cannot continue paging`)
    }
    after = next
  }

  throw new Error(`OpenAI Admin API listing for ${path} exceeded ${MAX_PAGES} pages; refusing to return a partial list`)
}

/** OpenAI の日時は UNIX 秒。0・未設定は「なし」として扱う */
function fromUnixSeconds(value: number | null | undefined): Date | null {
  return value ? new Date(value * 1000) : null
}

function toDiscoveredKey(raw: RawKey, id: string, ownerType: string | null, owner: RawOwner | null): DiscoveredOpenAIKey {
  return {
    keyId: id,
    name: raw.name ?? null,
    hint: openaiRedactedValueToHint(raw.redacted_value),
    createdAt: fromUnixSeconds(raw.created_at),
    expiresAt: fromUnixSeconds(raw.expires_at),
    lastUsedAt: fromUnixSeconds(raw.last_used_at),
    ownerType,
    ownerId: owner?.id ?? null,
    ownerName: owner?.name ?? null,
  }
}

/**
 * 組織のプロジェクトを列挙する（GET /organization/projects）。
 * アーカイブ済みのプロジェクトはキー一覧の取得が 400 になるため含めない（API の既定）。
 */
export async function fetchProjects(adminApiKey: string): Promise<OpenAIProject[]> {
  const rows = await listAll<{ id?: string; name?: string | null }>(adminApiKey, '/organization/projects')
  return rows.flatMap((project) => (project.id ? [{ id: project.id, name: project.name ?? null }] : []))
}

/**
 * プロジェクトの API キーを列挙する（GET /organization/projects/{project_id}/api_keys）。
 *
 * - `owner_project_access=any`: 既定では、所有者がプロジェクトから外れたキーが一覧に出ない。
 *   退職者のキーこそ棚卸しの対象であり、消えたと誤って扱わないためにも含める
 * - `status` は渡さない: 履歴の取得に対応していない組織では `all` / `inactive` が 400 になるため
 */
export async function fetchProjectApiKeys(
  adminApiKey: string,
  projectId: string,
): Promise<DiscoveredOpenAIProjectKey[]> {
  const rows = await listAll<
    RawKey & {
      status?: string | null
      owner_project_access?: string | null
      owner?: { type?: string | null; user?: RawOwner | null; service_account?: RawOwner | null } | null
    }
  >(adminApiKey, `/organization/projects/${encodeURIComponent(projectId)}/api_keys`, { owner_project_access: 'any' })

  return rows.flatMap((row) =>
    row.id
      ? [{
          ...toDiscoveredKey(row, row.id, row.owner?.type ?? null, row.owner?.service_account ?? row.owner?.user ?? null),
          status: row.status ?? null,
          ownerProjectAccess: row.owner_project_access ?? null,
        }]
      : [],
  )
}

/**
 * 組織の Admin API Key を列挙する（GET /organization/admin_api_keys）。
 *
 * 応答に状態は含まれない。このエンドポイントはプロジェクトのキーも返すことがあるため
 * （API 定義の概要も "organization and project API keys"）、Admin API Key だけに絞る
 */
export async function fetchAdminApiKeys(adminApiKey: string): Promise<DiscoveredOpenAIKey[]> {
  const rows = await listAll<RawKey & { owner?: (RawOwner & { type?: string | null }) | null }>(
    adminApiKey,
    '/organization/admin_api_keys',
  )
  return rows.flatMap((row) =>
    row.id && row.redacted_value?.startsWith('sk-admin')
      ? [toDiscoveredKey(row, row.id, row.owner?.type ?? null, row.owner ?? null)]
      : [],
  )
}
