import { describe, it, expect, vi, beforeEach } from 'vitest'
import { type NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  deactivateLocationPreset: vi.fn(),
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
  deactivateLocationPreset: mocks.deactivateLocationPreset,
  LocationConfigError: class LocationConfigError extends Error {
    constructor(message: string, public readonly code: string) {
      super(message)
      this.name = 'LocationConfigError'
    }
  },
}))

import { POST } from './route'

const AUTHED_SESSION = { user: { id: 'user-1', organizationId: 'org-1', role: 'admin' } }
const mockCtx = { params: Promise.resolve({}) }

function makeRequest(body: unknown): NextRequest {
  return new Request('http://localhost/api/settings/location-services/deactivate-preset', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }) as unknown as NextRequest
}

describe('POST /api/settings/location-services/deactivate-preset', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.userFindFirst.mockResolvedValue({ role: 'admin' })
    mocks.auth.mockResolvedValue(AUTHED_SESSION)
  })

  it('セッションがない場合 401 を返す', async () => {
    mocks.auth.mockResolvedValue(null)
    const res = await POST(makeRequest({ serviceId: 'lsvc-1' }), mockCtx)
    expect(res.status).toBe(401)
  })

  it('member ロールの場合 403 を返す', async () => {
    mocks.userFindFirst.mockResolvedValue({ role: 'member' })
    const res = await POST(makeRequest({ serviceId: 'lsvc-1' }), mockCtx)
    expect(res.status).toBe(403)
  })

  it('サービスを無効化して success を返す', async () => {
    mocks.deactivateLocationPreset.mockResolvedValue(undefined)

    const res = await POST(makeRequest({ serviceId: 'lsvc-1' }), mockCtx)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
  })

  it('location で使用中の場合 409 を返す', async () => {
    const { LocationConfigError } = await import('@seiton/db')
    mocks.deactivateLocationPreset.mockRejectedValue(new LocationConfigError('使用中', 'IN_USE'))

    const res = await POST(makeRequest({ serviceId: 'lsvc-1' }), mockCtx)
    expect(res.status).toBe(409)
  })

  it('サービスが存在しない場合 404 を返す', async () => {
    const { LocationConfigError } = await import('@seiton/db')
    mocks.deactivateLocationPreset.mockRejectedValue(new LocationConfigError('Service not found', 'NOT_FOUND'))

    const res = await POST(makeRequest({ serviceId: 'lsvc-unknown' }), mockCtx)
    expect(res.status).toBe(404)
  })
})
