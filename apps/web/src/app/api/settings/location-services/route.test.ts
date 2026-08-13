import { describe, it, expect, vi, beforeEach } from 'vitest'
import { type NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  getActiveLocationServices: vi.fn(),
  createCustomLocationService: vi.fn(),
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
  getActiveLocationServices: mocks.getActiveLocationServices,
  createCustomLocationService: mocks.createCustomLocationService,
  LocationConfigError: class LocationConfigError extends Error {
    constructor(message: string, public readonly code: string) {
      super(message)
      this.name = 'LocationConfigError'
    }
  },
}))

import { GET, POST } from './route'

const AUTHED_SESSION = { user: { id: 'user-1', organizationId: 'org-1', role: 'admin' } }
const MEMBER_SESSION = { user: { id: 'user-1', organizationId: 'org-1', role: 'member' } }
const mockCtx = { params: Promise.resolve({}) }

function makeGetRequest(): NextRequest {
  return new Request('http://localhost/api/settings/location-services') as unknown as NextRequest
}

function makePostRequest(body: unknown): NextRequest {
  return new Request('http://localhost/api/settings/location-services', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }) as unknown as NextRequest
}

describe('GET /api/settings/location-services', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.userFindFirst.mockResolvedValue({ role: 'admin' })
    mocks.auth.mockResolvedValue(AUTHED_SESSION)
  })

  it('セッションがない場合 401 を返す', async () => {
    mocks.auth.mockResolvedValue(null)
    const res = await GET(makeGetRequest(), mockCtx)
    expect(res.status).toBe(401)
  })

  it('サービス一覧を返す', async () => {
    const services = [{ id: 'lsvc-1', name: 'GitHub' }]
    mocks.getActiveLocationServices.mockResolvedValue(services)

    const res = await GET(makeGetRequest(), mockCtx)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.services).toEqual(services)
  })
})

describe('POST /api/settings/location-services', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.userFindFirst.mockResolvedValue({ role: 'admin' })
    mocks.auth.mockResolvedValue(AUTHED_SESSION)
  })

  it('セッションがない場合 401 を返す', async () => {
    mocks.auth.mockResolvedValue(null)
    const res = await POST(makePostRequest({ name: 'Test' }), mockCtx)
    expect(res.status).toBe(401)
  })

  it('member ロールの場合 403 を返す', async () => {
    mocks.userFindFirst.mockResolvedValue({ role: 'member' })
    mocks.auth.mockResolvedValue(MEMBER_SESSION)
    const res = await POST(makePostRequest({ name: 'Test' }), mockCtx)
    expect(res.status).toBe(403)
  })

  it('バリデーションエラーの場合 400 を返す', async () => {
    const res = await POST(makePostRequest({ name: '' }), mockCtx)
    expect(res.status).toBe(400)
  })

  it('カスタムサービスを作成して 201 を返す', async () => {
    const service = { id: 'lsvc-1', name: '社内 Vault' }
    mocks.createCustomLocationService.mockResolvedValue(service)

    const res = await POST(makePostRequest({ name: '社内 Vault' }), mockCtx)
    expect(res.status).toBe(201)
    const body = await res.json()
    expect(body.service).toEqual(service)
  })

  it('重複の場合 409 を返す', async () => {
    const { LocationConfigError } = await import('@seiton/db')
    mocks.createCustomLocationService.mockRejectedValue(new LocationConfigError('重複', 'DUPLICATE'))

    const res = await POST(makePostRequest({ name: 'Existing' }), mockCtx)
    expect(res.status).toBe(409)
  })
})
