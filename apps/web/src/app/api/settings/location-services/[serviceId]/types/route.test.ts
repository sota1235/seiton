import { describe, it, expect, vi, beforeEach } from 'vitest'
import { type NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  createCustomLocationType: vi.fn(),
  userFindFirst: vi.fn(),
}))

vi.mock('@/lib/auth', () => ({ auth: mocks.auth }))
vi.mock('@seiton/db', () => ({
  db: {
    query: {
      organizations: { findFirst: vi.fn().mockResolvedValue({ id: 'org-1' }) },
      users: { findFirst: mocks.userFindFirst },
    },
  },
  organizations: { id: 'id' },
  users: { id: 'id' },
  createCustomLocationType: mocks.createCustomLocationType,
  LocationConfigError: class LocationConfigError extends Error {
    constructor(message: string, public readonly code: string) {
      super(message)
      this.name = 'LocationConfigError'
    }
  },
}))

import { POST } from './route'

const AUTHED_SESSION = { user: { id: 'user-1', organizationId: 'org-1', role: 'admin' } }
const mockCtx = { params: Promise.resolve({ serviceId: 'lsvc-1' }) }

function makeRequest(body: unknown): NextRequest {
  return new Request('http://localhost/api/settings/location-services/lsvc-1/types', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }) as unknown as NextRequest
}

describe('POST /api/settings/location-services/[serviceId]/types', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.userFindFirst.mockResolvedValue({ role: 'admin' })
    mocks.auth.mockResolvedValue(AUTHED_SESSION)
  })

  it('member ロールの場合 403 を返す', async () => {
    mocks.userFindFirst.mockResolvedValue({ role: 'member' })
    const res = await POST(makeRequest({ name: 'KV エントリ' }), mockCtx)
    expect(res.status).toBe(403)
  })

  it('バリデーションエラーの場合 400 を返す', async () => {
    const res = await POST(makeRequest({ name: '' }), mockCtx)
    expect(res.status).toBe(400)
  })

  it('カスタムタイプを作成して 201 を返す', async () => {
    mocks.createCustomLocationType.mockResolvedValue({ id: 'ltype-1', name: 'KV エントリ' })

    const res = await POST(makeRequest({ name: 'KV エントリ' }), mockCtx)
    expect(res.status).toBe(201)
    const body = await res.json()
    expect(body.type).toEqual({ id: 'ltype-1', name: 'KV エントリ' })
    expect(mocks.createCustomLocationType).toHaveBeenCalledWith(
      'org-1',
      'lsvc-1',
      'KV エントリ',
      { actorType: 'user', actorId: 'user-1' },
    )
  })

  it('無効化されたサービスの場合 400 を返す', async () => {
    const { LocationConfigError } = await import('@seiton/db')
    mocks.createCustomLocationType.mockRejectedValue(
      new LocationConfigError('無効化されたサービスにはタイプを追加できません', 'INACTIVE_SERVICE'),
    )

    const res = await POST(makeRequest({ name: 'KV エントリ' }), mockCtx)
    expect(res.status).toBe(400)
  })

  it('重複の場合 409 を返す', async () => {
    const { LocationConfigError } = await import('@seiton/db')
    mocks.createCustomLocationType.mockRejectedValue(
      new LocationConfigError('重複', 'DUPLICATE'),
    )

    const res = await POST(makeRequest({ name: 'KV エントリ' }), mockCtx)
    expect(res.status).toBe(409)
  })
})
