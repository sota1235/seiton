import { fetchJsonWithTimeout } from './external-api'

const DEVIN_API_BASE = 'https://api.devin.ai'

/**
 * Devin API のエラー。status を持たせることで classifyScannerError が
 * HTTP ステータスコードとして分類できるようにする（403/404 は権限エラー扱い）。
 */
export class DevinApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message)
    this.name = 'DevinApiError'
  }
}

/** 一覧系エンドポイント共通のページング形式 */
type DevinListResponse<T> = {
  items?: T[]
  end_cursor?: string | null
  has_next_page?: boolean
}

export type DevinOrganization = {
  organizationId: string
  name: string | null
}

export type DiscoveredDevinSecret = {
  organizationId: string
  secretId: string
  /** シークレットの名前。名前のないシークレットは null */
  name: string | null
  rawMetadata: Record<string, unknown>
}

export type DevinServiceUser = {
  serviceUserId: string
  name: string | null
  expiresAt: Date | null
  deletedAt: Date | null
  /** 割り当てられたロール。organizationId が null なら Enterprise 全体のロール */
  roles: { name: string; organizationId: string | null }[]
}

/** issuer_status に格納する状態。active 以外は「発行元で失効」として扱われる */
export type DevinApiKeyStatus = 'active' | 'revoked' | 'expired' | 'inactive'

export type DiscoveredDevinApiKey = {
  apiKeyId: string
  name: string | null
  status: DevinApiKeyStatus
  createdAt: Date | null
  expiresAt: Date | null
  lastUsedAt: Date | null
}

async function devinGet<T>(apiKey: string, path: string, searchParams?: Record<string, string>): Promise<T> {
  const url = new URL(`${DEVIN_API_BASE}${path}`)
  for (const [key, value] of Object.entries(searchParams ?? {})) {
    url.searchParams.set(key, value)
  }

  // JSON でないレスポンス（ゲートウェイエラー等）は body が null になり、下の判定に任せる
  const { response, body } = await fetchJsonWithTimeout(url, {
    headers: { authorization: `Bearer ${apiKey}`, accept: 'application/json' },
  })

  if (!response.ok) {
    const detail = (body as { detail?: unknown } | null)?.detail
    throw new DevinApiError(
      `Devin API error (${response.status}) for ${path}${typeof detail === 'string' ? `: ${detail}` : ''}`,
      response.status,
    )
  }
  return body as T
}

/** 1 ページの取得件数（API の上限） */
const PAGE_SIZE = '200'

/** ページ数の上限。超えた場合は途中までの結果を返さず throw する */
const MAX_PAGES = 200

/**
 * 一覧系エンドポイントを最後まで読む。
 *
 * NOTE: 全件を読めなかった場合は、途中までの配列を返さず throw する。呼び出し側は結果を
 * 「全件」として消失判定に使うため、黙って切り詰めると残っているものが消えたと記録される
 */
async function listAll<T>(
  apiKey: string,
  path: string,
  options: { params?: Record<string, string>; paged?: boolean } = {},
): Promise<T[]> {
  const results: T[] = []
  let after: string | null = null

  for (let page = 1; page <= MAX_PAGES; page++) {
    const body: DevinListResponse<T> | null = await devinGet(apiKey, path, {
      ...options.params,
      ...(options.paged === false ? {} : { first: PAGE_SIZE }),
      ...(after ? { after } : {}),
    })
    if (!Array.isArray(body?.items)) {
      throw new Error(`Devin API returned an unexpected response for ${path}`)
    }
    results.push(...body.items)

    if (!body.has_next_page) return results
    if (options.paged === false || !body.end_cursor || body.end_cursor === after) {
      throw new Error(`Devin API returned has_next_page without a usable cursor for ${path}; cannot continue paging`)
    }
    after = body.end_cursor
  }

  throw new Error(`Devin API listing for ${path} exceeded ${MAX_PAGES} pages; refusing to return a partial list`)
}

/**
 * Unix 時刻を Date にする。値がない・解釈できない場合は null。
 * created_at 等の単位は仕様に書かれていない（同じ API の他の項目は秒）。ミリ秒で返されても
 * 数万年先の日付にならないよう、桁で見分ける（1e11 秒は西暦 5138 年）
 */
export function parseDevinTimestamp(value: unknown): Date | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null
  const date = new Date(value > 1e11 ? value : value * 1000)
  return Number.isNaN(date.getTime()) ? null : date
}

/**
 * API キー自身の service user の ID を取得する（GET /v3/self。権限は不要）。
 * service user のキーでない（Personal Access Token 等の）場合は null を返す
 */
export async function fetchSelfServiceUserId(apiKey: string): Promise<string | null> {
  const self = await devinGet<{ principal_type?: string; service_user_id?: string } | null>(apiKey, '/v3/self')
  if (!self?.principal_type) throw new Error('Devin API returned an unexpected response for /v3/self')
  if (self.principal_type !== 'service_user') return null
  if (!self.service_user_id) throw new Error('Devin API returned no service_user_id for /v3/self')
  return self.service_user_id
}

/** Enterprise 配下の組織を列挙する（要 ViewOrganizations） */
export async function fetchOrganizations(apiKey: string): Promise<DevinOrganization[]> {
  const rows = await listAll<{ org_id: string; name?: string | null }>(apiKey, '/v3/enterprise/organizations')
  return rows.map((row) => ({ organizationId: row.org_id, name: row.name ?? null }))
}

/**
 * 組織の Secrets を列挙する（要 ManageOrgSecrets）。レスポンスに値は含まれない。
 *
 * NOTE: `note` は利用者の自由記述で、認証情報の一部が書かれている可能性があるため取り込まない
 */
export async function fetchOrganizationSecrets(
  apiKey: string,
  organizationId: string,
): Promise<DiscoveredDevinSecret[]> {
  const rows = await listAll<{
    secret_id: string
    key?: string | null
    secret_type?: string
    access_type?: string
    is_sensitive?: boolean
    created_by?: string
    created_at?: number
    updated_by?: string | null
    updated_at?: number | null
  }>(apiKey, `/v3/organizations/${encodeURIComponent(organizationId)}/secrets`)

  return rows.map((row) => ({
    organizationId,
    secretId: row.secret_id,
    name: row.key || null,
    rawMetadata: {
      secretId: row.secret_id,
      name: row.key ?? null,
      secretType: row.secret_type ?? null,
      accessType: row.access_type ?? null,
      isSensitive: row.is_sensitive ?? null,
      createdBy: row.created_by ?? null,
      createdAt: parseDevinTimestamp(row.created_at)?.toISOString() ?? null,
      updatedBy: row.updated_by ?? null,
      updatedAt: parseDevinTimestamp(row.updated_at)?.toISOString() ?? null,
    },
  }))
}

/**
 * Enterprise の service user を列挙する（要 ViewAccountMembership）。
 * 期限切れ・削除済みも含める。含めないと、登録済みのキーの失効を状態として受け取れない
 */
export async function fetchServiceUsers(apiKey: string): Promise<DevinServiceUser[]> {
  const rows = await listAll<{
    service_user_id: string
    name?: string | null
    expires_at?: number | null
    deleted_at?: number | null
    role_assignments?: { org_id?: string | null; role?: { role_name?: string } }[]
  }>(apiKey, '/v3/enterprise/members/service-users', { params: { include_inactive: 'true' } })

  return rows.map((row) => ({
    serviceUserId: row.service_user_id,
    name: row.name ?? null,
    expiresAt: parseDevinTimestamp(row.expires_at),
    deletedAt: parseDevinTimestamp(row.deleted_at),
    roles: (row.role_assignments ?? []).flatMap((assignment) =>
      assignment.role?.role_name
        ? [{ name: assignment.role.role_name, organizationId: assignment.org_id ?? null }]
        : [],
    ),
  }))
}

/** service user の期限は、その service user のすべてのキーに効く。早いほうを有効期限とする */
function earliest(a: Date | null, b: Date | null): Date | null {
  if (!a) return b
  if (!b) return a
  return a.getTime() <= b.getTime() ? a : b
}

/**
 * service user の API キーを列挙する（要 ManageAccountServiceUsers。beta の API）。
 * レスポンスにキーの値は含まれない。失効・期限切れのキーも含めて返す
 */
export async function fetchServiceUserApiKeys(
  apiKey: string,
  serviceUser: DevinServiceUser,
  now: Date = new Date(),
): Promise<DiscoveredDevinApiKey[]> {
  // このエンドポイントだけは first / after を受け付けない
  const rows = await listAll<{
    api_key_id: string
    api_key_name?: string | null
    created_at?: number
    expires_at?: number | null
    revoked_at?: number | null
    last_used_at?: number | null
    is_active?: boolean
  }>(
    apiKey,
    `/v3beta1/enterprise/service-users/${encodeURIComponent(serviceUser.serviceUserId)}/api-keys`,
    { params: { status: 'all' }, paged: false },
  )

  return rows.map((row) => {
    const expiresAt = earliest(parseDevinTimestamp(row.expires_at), serviceUser.expiresAt)
    // service user を削除すると、そのキーもすぐに使えなくなる
    const revoked = (row.revoked_at ?? null) !== null || serviceUser.deletedAt !== null
    const expired = expiresAt !== null && expiresAt.getTime() <= now.getTime()
    return {
      apiKeyId: row.api_key_id,
      name: row.api_key_name || null,
      status: revoked ? 'revoked' : expired ? 'expired' : row.is_active === false ? 'inactive' : 'active',
      createdAt: parseDevinTimestamp(row.created_at),
      expiresAt,
      lastUsedAt: parseDevinTimestamp(row.last_used_at),
    }
  })
}
