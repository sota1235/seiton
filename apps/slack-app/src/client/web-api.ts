import { GoogleAuth, type IdTokenClient } from 'google-auth-library'
import type { ManualPermissions } from '@seiton/shared'

export type LocationDetail = {
  location: {
    id: string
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
  slackUserId: string
  credential: {
    serviceId: string
    keyTypeId: string
    purpose?: string
    /** permissions は jsonb。API 側の permissionsSchema と形を揃える必要がある */
    permissions?: ManualPermissions
    ownerTeamId?: string
    sensitivityLevel?: 'critical' | 'high' | 'medium' | 'low'
    rotationPeriodDays?: number
    identifierHint?: string
  }
}

export type EnrichmentResponse = {
  credential: { id: string; serviceName: string }
  linkedLocationCount: number
  resolvedInboxCount: number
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

export type SendDmRequest = {
  inboxItemId: string
  /** 転送先ユーザーに送り直す enrichment 依頼 DM の対象 Location */
  locationId: string
  targetSlackUserId: string
}

export class WebApiClient {
  private idTokenClient: Promise<IdTokenClient> | null = null

  constructor(
    private baseUrl: string,
    private token: string,
    /** 設定時、IAP を通過するための Google-signed ID Token をリクエストに付与する */
    private idTokenAudience?: string,
  ) {}

  /**
   * IAP 通過用の Google-signed ID Token を取得する（Cloud Run のメタデータサーバー経由。
   * トークンのキャッシュ・リフレッシュは google-auth-library に任せる）。
   * Authorization ヘッダは INTERNAL_API_SECRET が使用しているため、
   * IAP が同様に受け付ける Proxy-Authorization ヘッダに載せる
   */
  private async fetchIdToken(audience: string): Promise<string> {
    this.idTokenClient ??= new GoogleAuth().getIdTokenClient(audience)
    const client = await this.idTokenClient
    return client.idTokenProvider.fetchIdToken(audience)
  }

  private async request<T>(path: string, options: RequestInit = {}): Promise<T> {
    const iapHeaders: Record<string, string> = this.idTokenAudience
      ? { 'proxy-authorization': `Bearer ${await this.fetchIdToken(this.idTokenAudience)}` }
      : {}

    const res = await fetch(`${this.baseUrl}${path}`, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        authorization: `Bearer ${this.token}`,
        ...iapHeaders,
        ...options.headers,
      },
    })

    if (!res.ok) {
      const body = await res.text()
      throw new Error(`API request failed: ${res.status} ${body}`)
    }

    return res.json() as Promise<T>
  }

  async getLocation(locationId: string, organizationId: string): Promise<LocationDetail> {
    return this.request(`/api/internal/locations/${locationId}`, {
      headers: { 'x-organization-id': organizationId },
    })
  }

  async submitEnrichment(data: EnrichmentRequest, organizationId: string): Promise<EnrichmentResponse> {
    return this.request('/api/internal/enrichment', {
      method: 'POST',
      headers: { 'x-organization-id': organizationId },
      body: JSON.stringify(data),
    })
  }

  async getTeams(organizationId: string): Promise<{ items: TeamItem[] }> {
    return this.request('/api/internal/teams', {
      headers: { 'x-organization-id': organizationId },
    })
  }

  async getCredentialOptions(organizationId: string): Promise<{ services: CredentialServiceOption[] }> {
    return this.request('/api/internal/credential-options', {
      headers: { 'x-organization-id': organizationId },
    })
  }

  async sendDm(data: SendDmRequest, organizationId: string): Promise<void> {
    await this.request('/api/internal/send-dm', {
      method: 'POST',
      headers: { 'x-organization-id': organizationId },
      body: JSON.stringify(data),
    })
  }
}
