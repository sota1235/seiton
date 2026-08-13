import { describe, it, expect, vi, beforeEach } from 'vitest'
import { type NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  renameCustomLocationService: vi.fn(),
  deleteCustomLocationService: vi.fn(),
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
  renameCustomLocationService: mocks.renameCustomLocationService,
  deleteCustomLocationService: mocks.deleteCustomLocationService,
  LocationConfigError: class LocationConfigError extends Error {
    constructor(message: string, public readonly code: string) {
      super(message)
      this.name = 'LocationConfigError'
    }
  },
}))

import { PATCH, DELETE } from './route'

const AUTHED_SESSION = { user: { id: 'user-1', organizationId: 'org-1', role: 'admin' } }
const mockCtx = { params: Promise.resolve({ serviceId: 'lsvc-1' }) }

function makePatchRequest(body: unknown): NextRequest {
  return new Request('http://localhost/api/settings/location-services/lsvc-1', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }) as unknown as NextRequest
}

function makeDeleteRequest(): NextRequest {
  return new Request('http://localhost/api/settings/location-services/lsvc-1', {
    method: 'DELETE',
  }) as unknown as NextRequest
}

describe('PATCH /api/settings/location-services/[serviceId]', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.userFindFirst.mockResolvedValue({ role: 'admin' })
    mocks.auth.mockResolvedValue(AUTHED_SESSION)
  })

  it('member ロールの場合 403 を返す', async () => {
    mocks.userFindFirst.mockResolvedValue({ role: 'member' })
    const res = await PATCH(makePatchRequest({ name: 'New' }), mockCtx)
    expect(res.status).toBe(403)
  })

  it('バリデーションエラーの場合 400 を返す', async () => {
    const res = await PATCH(makePatchRequest({ name: '' }), mockCtx)
    expect(res.status).toBe(400)
  })

  it('サービス名を変更して返す', async () => {
    mocks.renameCustomLocationService.mockResolvedValue({ id: 'lsvc-1', name: 'New' })

    const res = await PATCH(makePatchRequest({ name: 'New' }), mockCtx)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.service).toEqual({ id: 'lsvc-1', name: 'New' })
  })

  it('プリセットサービスの場合 400 を返す', async () => {
    const { LocationConfigError } = await import('@seiton/db')
    mocks.renameCustomLocationService.mockRejectedValue(
      new LocationConfigError('プリセットサービスは変更できません', 'PRESET_IMMUTABLE'),
    )

    const res = await PATCH(makePatchRequest({ name: 'New' }), mockCtx)
    expect(res.status).toBe(400)
  })

  it('同名サービスが存在する場合 409 を返す', async () => {
    const { LocationConfigError } = await import('@seiton/db')
    mocks.renameCustomLocationService.mockRejectedValue(
      new LocationConfigError('重複', 'DUPLICATE'),
    )

    const res = await PATCH(makePatchRequest({ name: 'New' }), mockCtx)
    expect(res.status).toBe(409)
  })
})

describe('DELETE /api/settings/location-services/[serviceId]', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.userFindFirst.mockResolvedValue({ role: 'admin' })
    mocks.auth.mockResolvedValue(AUTHED_SESSION)
  })

  it('member ロールの場合 403 を返す', async () => {
    mocks.userFindFirst.mockResolvedValue({ role: 'member' })
    const res = await DELETE(makeDeleteRequest(), mockCtx)
    expect(res.status).toBe(403)
  })

  it('サービスを削除して success を返す', async () => {
    mocks.deleteCustomLocationService.mockResolvedValue(undefined)

    const res = await DELETE(makeDeleteRequest(), mockCtx)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
  })

  it('サービスが存在しない場合 404 を返す', async () => {
    const { LocationConfigError } = await import('@seiton/db')
    mocks.deleteCustomLocationService.mockRejectedValue(
      new LocationConfigError('Service not found', 'NOT_FOUND'),
    )

    const res = await DELETE(makeDeleteRequest(), mockCtx)
    expect(res.status).toBe(404)
  })

  it('location で使用中の場合 409 を返す', async () => {
    const { LocationConfigError } = await import('@seiton/db')
    mocks.deleteCustomLocationService.mockRejectedValue(
      new LocationConfigError('使用中', 'IN_USE'),
    )

    const res = await DELETE(makeDeleteRequest(), mockCtx)
    expect(res.status).toBe(409)
  })
})
