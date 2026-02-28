export type LocationDetail = {
  location: {
    id: string
    identifier: string
    integrationType: string
    locationType: string
    path: string
    setterEmail: string | null
    integrationName: string | null
  }
  substance: {
    id: string
    serviceName: string
  } | null
  unlinkedLocations: Array<{
    id: string
    identifier: string
    integrationType: string
    path: string
    integrationName: string | null
  }>
}

export type EnrichmentRequest = {
  locationId: string
  slackUserId: string
  substance: {
    serviceName: string
    keyType: string
    purpose?: string
    permissions?: string
    ownerTeamName?: string
    sensitivityLevel?: 'critical' | 'high' | 'medium' | 'low'
    rotationPeriodDays?: number
    identifierHint?: string
  }
}

export type EnrichmentResponse = {
  substance: { id: string; serviceName: string }
  linkedLocationCount: number
  resolvedInboxCount: number
}

export type SendDmRequest = {
  inboxItemId: string
  targetSlackUserId: string
}

export type InboxItemDetail = {
  id: string
  type: string
  status: string
  severity: string
  title: string
  description: string | null
  location: {
    id: string
    identifier: string
    path: string
    integrationType: string
    integrationName: string | null
  } | null
  risk: {
    id: string
    severity: string
    policyName: string
    policyDescription: string | null
  } | null
  substance: {
    id: string
    ownerTeamName: string | null
    ownerSlackUserId: string | null
  } | null
}

export class WebApiClient {
  constructor(
    private baseUrl: string,
    private token: string,
  ) {}

  private async request<T>(path: string, options: RequestInit = {}): Promise<T> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        authorization: `Bearer ${this.token}`,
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

  async sendDm(data: SendDmRequest, organizationId: string): Promise<void> {
    await this.request('/api/internal/send-dm', {
      method: 'POST',
      headers: { 'x-organization-id': organizationId },
      body: JSON.stringify(data),
    })
  }

  async getInboxItem(id: string, organizationId: string): Promise<InboxItemDetail> {
    return this.request(`/api/internal/inbox/${id}`, {
      headers: { 'x-organization-id': organizationId },
    })
  }

  async resolveInboxItem(id: string, organizationId: string): Promise<void> {
    await this.request(`/api/internal/inbox/${id}/resolve`, {
      method: 'POST',
      headers: { 'x-organization-id': organizationId },
    })
  }

  async snoozeInboxItem(id: string, organizationId: string): Promise<void> {
    await this.request(`/api/internal/inbox/${id}/snooze`, {
      method: 'POST',
      headers: { 'x-organization-id': organizationId },
    })
  }
}
