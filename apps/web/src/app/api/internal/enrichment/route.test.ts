import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { type NextRequest } from 'next/server'

const originalEnv = process.env

const mocks = vi.hoisted(() => ({
  resolveSlackUser: vi.fn(),
  servicesFindFirst: vi.fn(),
  performEnrichment: vi.fn(),
  eq: vi.fn((column: unknown, value: unknown) => ({ op: 'eq', column, value })),
  EnrichmentError: class EnrichmentError extends Error {
    code: string
    constructor(message: string, code: string) {
      super(message)
      this.name = 'EnrichmentError'
      this.code = code
    }
  },
}))

vi.mock('drizzle-orm', () => ({
  eq: mocks.eq,
}))

vi.mock('@/lib/slack-users', () => ({ resolveSlackUser: mocks.resolveSlackUser }))

vi.mock('@seiton/db', () => ({
  db: {
    query: {
      services: { findFirst: mocks.servicesFindFirst },
    },
  },
  services: { id: 'id' },
  performEnrichment: mocks.performEnrichment,
  EnrichmentError: mocks.EnrichmentError,
  CredentialServiceError: class CredentialServiceError extends Error {
    constructor(message: string, public readonly code: string) {
      super(message)
      this.name = 'CredentialServiceError'
    }
  },
  ServiceConfigError: class ServiceConfigError extends Error {
    constructor(message: string, public readonly code: string) {
      super(message)
      this.name = 'ServiceConfigError'
    }
  },
}))

import { POST } from './route'

function makeRequest(body: unknown, headers: Record<string, string> = {}): NextRequest {
  return new Request('http://localhost/api/internal/enrichment', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      authorization: 'Bearer test-secret-with-sufficient-entropy-0123456789',
      ...headers,
    },
    body: JSON.stringify(body),
  }) as unknown as NextRequest
}

const ENV = {
  INTERNAL_API_SECRET: 'test-secret-with-sufficient-entropy-0123456789',
  // Internal API が操作する組織は、リクエストではなくサーバー側の設定で決まる
  SLACK_ORGANIZATION_ID: 'org-1',
}

const validBody = {
  locationId: 'loc-1',
  slackUserId: 'U12345',
  credential: { serviceId: 'svc-1', keyTypeId: 'kt-1' },
}

const mockCtx = { params: Promise.resolve({}) }

describe('POST /api/internal/enrichment', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    process.env = { ...originalEnv, ...ENV }
    mocks.resolveSlackUser.mockResolvedValue(null)
  })

  afterEach(() => {
    process.env = originalEnv
  })

  it('認証なしの場合 401 を返す', async () => {
    const res = await POST(
      new Request('http://localhost/api/internal/enrichment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      }) as unknown as NextRequest,
      mockCtx,
    )

    expect(res.status).toBe(401)
  })

  it('バリデーションエラーの場合 400 を返す', async () => {
    const res = await POST(makeRequest({ invalid: true }), mockCtx)

    expect(res.status).toBe(400)
  })

  it('enrichment を実行して結果を返す', async () => {
    mocks.resolveSlackUser.mockResolvedValue({ id: 'user-1' })
    mocks.performEnrichment.mockResolvedValue({
      credential: { id: 'sub-1', serviceId: 'svc-1' },
      linkedLocationCount: 2,
    })
    mocks.servicesFindFirst.mockResolvedValue({ id: 'svc-1', name: 'GitHub' })

    const res = await POST(
      makeRequest({
        locationId: 'loc-1',
        slackUserId: 'U12345',
        credential: { serviceId: 'svc-1', keyTypeId: 'kt-1' },
      }),
      mockCtx,
    )

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.credential.id).toBe('sub-1')
    expect(body.credential.serviceName).toBe('GitHub')
    expect(body.linkedLocationCount).toBe(2)
    expect(mocks.performEnrichment).toHaveBeenCalledWith(
      expect.objectContaining({
        locationId: 'loc-1',
        enrichmentSource: 'slack',
        // Slack から入力したユーザーが既定の管理者になる
        createdByUserId: 'user-1',
        actorType: 'slack_user',
        actorId: 'user-1',
      }),
    )
  })

  it('NOT_FOUND エラーの場合 404 を返す', async () => {
    mocks.performEnrichment.mockRejectedValue(
      new mocks.EnrichmentError('Location not found', 'NOT_FOUND'),
    )

    const res = await POST(
      makeRequest({
        locationId: 'loc-999',
        slackUserId: 'U12345',
        credential: { serviceId: 'svc-1', keyTypeId: 'kt-1' },
      }),
      mockCtx,
    )

    expect(res.status).toBe(404)
  })
})

describe('操作対象の組織と操作者', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    process.env = { ...originalEnv, ...ENV }
    mocks.resolveSlackUser.mockResolvedValue(null)
    mocks.performEnrichment.mockResolvedValue({
      credential: { id: 'sub-1', serviceId: 'svc-1' },
      linkedLocationCount: 1,
    })
    mocks.servicesFindFirst.mockResolvedValue({ id: 'svc-1', name: 'GitHub' })
  })

  afterEach(() => {
    process.env = originalEnv
  })

  it('サーバー側で設定された組織に対して実行する', async () => {
    await POST(makeRequest(validBody), mockCtx)

    expect(mocks.performEnrichment).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: 'org-1', locationId: 'loc-1' }),
    )
  })

  it('別の組織を指定した呼び出しは 403 で拒否し、何も登録しない', async () => {
    const res = await POST(makeRequest(validBody, { 'x-organization-id': 'org-victim' }), mockCtx)

    expect(res.status).toBe(403)
    expect(mocks.resolveSlackUser).not.toHaveBeenCalled()
    expect(mocks.performEnrichment).not.toHaveBeenCalled()
  })

  it('ボディに組織や操作者を書いても無視する', async () => {
    await POST(
      makeRequest({
        ...validBody,
        organizationId: 'org-victim',
        actorId: 'user-victim',
        createdByUserId: 'user-victim',
        adminUserIds: ['user-victim'],
      }),
      mockCtx,
    )

    const params = mocks.performEnrichment.mock.calls[0]?.[0]
    expect(params.organizationId).toBe('org-1')
    expect(params.actorId).toBeNull()
    expect(params.createdByUserId).toBeNull()
    expect(params).not.toHaveProperty('adminUserIds')
  })

  it('Slack で回答した人を、設定された組織のユーザーとして特定する', async () => {
    mocks.resolveSlackUser.mockResolvedValue({ id: 'user-1' })

    await POST(makeRequest(validBody), mockCtx)

    expect(mocks.resolveSlackUser).toHaveBeenCalledTimes(1)
    expect(mocks.resolveSlackUser).toHaveBeenCalledWith({ organizationId: 'org-1', slackUserId: 'U12345' })
    expect(mocks.performEnrichment).toHaveBeenCalledWith(
      expect.objectContaining({
        actorType: 'slack_user',
        actorId: 'user-1',
        // Slack から入力したユーザーが既定の管理者になる
        createdByUserId: 'user-1',
      }),
    )
  })

  it('対応する seiton ユーザーがいない場合は、操作者なし・管理者なしで登録する', async () => {
    mocks.resolveSlackUser.mockResolvedValue(null)

    const res = await POST(makeRequest(validBody), mockCtx)

    expect(res.status).toBe(200)
    expect(mocks.performEnrichment).toHaveBeenCalledWith(
      expect.objectContaining({ actorType: 'slack_user', actorId: null, createdByUserId: null }),
    )
  })

  it.each([
    ['チャンネルの ID', 'C012ABCDEF'],
    ['チャンネル名', '#general'],
    ['ハイフンを含む値', 'U-other-org'],
    ['空文字', ''],
  ])('slackUserId が%sの場合は 400 で拒否する', async (_label, slackUserId) => {
    const res = await POST(makeRequest({ ...validBody, slackUserId }), mockCtx)

    expect(res.status).toBe(400)
    expect(mocks.resolveSlackUser).not.toHaveBeenCalled()
    expect(mocks.performEnrichment).not.toHaveBeenCalled()
  })
})
