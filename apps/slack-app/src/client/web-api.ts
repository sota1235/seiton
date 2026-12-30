import { GoogleAuth } from 'google-auth-library'
import type { ManualPermissions } from '@seiton/shared'

export type LocationDetail = {
  location: {
    id: string
    /** 任意の表示名。未設定なら null */
    name: string | null
    identifier: string
    serviceName: string
    typeName: string
    path: string
    setterEmail: string | null
    integrationName: string | null
  }
  credential: {
    id: string
    serviceName: string
  } | null
  unlinkedLocations: Array<{
    id: string
    identifier: string
    serviceName: string
    path: string
    integrationName: string | null
  }>
}

export type EnrichmentRequest = {
  locationId: string
  /** 一緒に紐付ける Location。省略すると同じ識別子のすべてに紐付くため、選んでいなくても空配列を送る */
  additionalLocationIds: string[]
  credential: {
    serviceId: string
    keyTypeId: string
    purpose?: string
    /** permissions は jsonb。API 側の permissionsSchema と形を揃える必要がある */
    permissions?: ManualPermissions
    ownerTeamId?: string
    sensitivityLevel?: 'critical' | 'high' | 'medium' | 'low'
  }
}

export type EnrichmentResponse = {
  credential: { id: string; serviceName: string }
  linkedLocationCount: number
}

export type CredentialServiceOption = {
  id: string
  name: string
  iconUrl: string | null
  isPreset: boolean
  isActive: boolean
  keyTypes: Array<{
    id: string
    name: string
    isPreset: boolean
  }>
}

export type TeamItem = {
  id: string
  name: string
}

const IAP_JWT_LIFETIME_SECONDS = 3600
// 期限切れ間際のトークン使用を避けるため、期限の5分前に再取得する
const IAP_JWT_REFRESH_MARGIN_MS = 5 * 60 * 1000
// パスごとのトークンキャッシュの上限（超えたら全クリアする素朴な運用）
const IAP_JWT_CACHE_MAX_ENTRIES = 1000

// 応答がないまま待ち続けると、利用者に失敗を知らせる DM も送れない
const REQUEST_TIMEOUT_MS = 10_000

/** web の Internal API がエラーを返した。code は利用者への案内を選ぶのに使う */
export class WebApiError extends Error {
  readonly code: string | null

  constructor(status: number, body: string) {
    super(`API request failed: ${status} ${body}`)
    this.name = 'WebApiError'
    this.code = parseErrorCode(body)
  }
}

function parseErrorCode(body: string): string | null {
  try {
    const code = (JSON.parse(body) as { code?: unknown } | null)?.code
    return typeof code === 'string' ? code : null
  } catch {
    return null
  }
}

/**
 * どのメソッドも、操作した人の Slack ユーザー ID を渡す。
 * web がその人を seiton のメンバーに解決し、その人の組織のデータだけを扱う
 */
export class WebApiClient {
  private auth = new GoogleAuth()
  private iapJwtCache = new Map<string, { token: string; expiresAtMs: number }>()

  constructor(
    private baseUrl: string,
    private token: string,
    /**
     * 設定時、IAP を通過するための self-signed JWT をリクエストに付与する。
     * audience はリクエストの完全な URL（baseUrl + path）から構築するため、
     * この値は IAP 認証の有効化フラグとして機能する（baseUrl と同じ値を設定する運用）
     */
    private idTokenAudience?: string,
  ) {}

  /**
   * IAP 通過用のトークンを取得する。
   * Google 管理 OAuth クライアントの IAP は OIDC ID Token によるプログラマティック認証を
   * 受け付けないため（sota1235_terraform#52 参照）、SA の self-signed JWT を
   * iamcredentials signJwt API で署名して使う。
   * NOTE: IAP は aud にリクエストの完全な URL（スキーム+ホスト+パス）との完全一致を
   * 要求する（前方一致は不可。実測で確認済み）ため、パスごとにトークンを発行・キャッシュする。
   * 自己署名には SA 自身への roles/iam.serviceAccountTokenCreator が必要（terraform で付与済み）。
   * Authorization ヘッダは INTERNAL_API_SECRET が使用しているため、
   * IAP が同様に受け付ける Proxy-Authorization ヘッダに載せる
   */
  private async fetchIapToken(audience: string): Promise<string> {
    const cached = this.iapJwtCache.get(audience)
    if (cached && Date.now() < cached.expiresAtMs - IAP_JWT_REFRESH_MARGIN_MS) {
      return cached.token
    }

    const client = await this.auth.getClient()
    const { client_email: saEmail } = await this.auth.getCredentials()
    if (!saEmail) {
      throw new Error('Failed to resolve service account email for IAP authentication')
    }

    const iat = Math.floor(Date.now() / 1000)
    const payload = JSON.stringify({
      iss: saEmail,
      sub: saEmail,
      aud: audience,
      iat,
      exp: iat + IAP_JWT_LIFETIME_SECONDS,
    })
    const res = await client.request<{ signedJwt: string }>({
      url: `https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${saEmail}:signJwt`,
      method: 'POST',
      data: { payload },
      timeout: REQUEST_TIMEOUT_MS,
    })

    if (this.iapJwtCache.size >= IAP_JWT_CACHE_MAX_ENTRIES) {
      this.iapJwtCache.clear()
    }
    this.iapJwtCache.set(audience, {
      token: res.data.signedJwt,
      expiresAtMs: (iat + IAP_JWT_LIFETIME_SECONDS) * 1000,
    })
    return res.data.signedJwt
  }

  private async request<T>(path: string, options: RequestInit = {}): Promise<T> {
    const iapHeaders: Record<string, string> = this.idTokenAudience
      ? { 'proxy-authorization': `Bearer ${await this.fetchIapToken(`${this.baseUrl}${path}`)}` }
      : {}

    const res = await fetch(`${this.baseUrl}${path}`, {
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      ...options,
      headers: {
        'Content-Type': 'application/json',
        authorization: `Bearer ${this.token}`,
        ...iapHeaders,
        ...options.headers,
      },
    })

    if (!res.ok) {
      throw new WebApiError(res.status, await res.text())
    }

    return res.json() as Promise<T>
  }

  async getLocation(locationId: string, slackUserId: string): Promise<LocationDetail> {
    return this.request(`/api/internal/locations/${locationId}`, {
      headers: { 'x-slack-user-id': slackUserId },
    })
  }

  async submitEnrichment(data: EnrichmentRequest, slackUserId: string): Promise<EnrichmentResponse> {
    return this.request('/api/internal/enrichment', {
      method: 'POST',
      headers: { 'x-slack-user-id': slackUserId },
      body: JSON.stringify(data),
    })
  }

  async getTeams(slackUserId: string): Promise<{ items: TeamItem[] }> {
    return this.request('/api/internal/teams', {
      headers: { 'x-slack-user-id': slackUserId },
    })
  }

  async getCredentialOptions(slackUserId: string): Promise<{ services: CredentialServiceOption[] }> {
    return this.request('/api/internal/credential-options', {
      headers: { 'x-slack-user-id': slackUserId },
    })
  }

  /** 依頼を、同じ組織のほかの人に転送する */
  async forwardInputRequest(locationId: string, targetSlackUserId: string, slackUserId: string): Promise<void> {
    await this.request(`/api/internal/input-requests/${encodeURIComponent(locationId)}/forward`, {
      method: 'POST',
      headers: { 'x-slack-user-id': slackUserId },
      body: JSON.stringify({ targetSlackUserId }),
    })
  }

  /** 依頼に「わからない」と答える */
  async declineInputRequest(locationId: string, slackUserId: string): Promise<void> {
    await this.request(`/api/internal/input-requests/${encodeURIComponent(locationId)}/decline`, {
      method: 'POST',
      headers: { 'x-slack-user-id': slackUserId },
    })
  }
}
