import { describe, it, expect, vi, beforeEach } from 'vitest'
import { type NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  deleteCustomLocationType: vi.fn(),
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
  deleteCustomLocationType: mocks.deleteCustomLocationType,
  LocationConfigError: class LocationConfigError extends Error {
    constructor(message: string, public readonly code: string) {
      super(message)
      this.name = 'LocationConfigError'
    }
  },
}))

import { DELETE } from './route'

const AUTHED_SESSION = { user: { id: 'user-1', organizationId: 'org-1', role: 'admin' } }
const mockCtx = { params: Promise.resolve({ serviceId: 'lsvc-1', typeId: 'ltype-1' }) }

function makeRequest(): NextRequest {
  return new Request('http://localhost/api/settings/location-services/lsvc-1/types/ltype-1', {
    method: 'DELETE',
  }) as unknown as NextRequest
}

describe('DELETE /api/settings/location-services/[serviceId]/types/[typeId]', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.userFindFirst.mockResolvedValue({ role: 'admin' })
    mocks.auth.mockResolvedValue(AUTHED_SESSION)
  })

  it('member ロールの場合 403 を返す', async () => {
    mocks.userFindFirst.mockResolvedValue({ role: 'member' })
    const res = await DELETE(makeRequest(), mockCtx)
    expect(res.status).toBe(403)
  })

  it('タイプを削除して success を返す（serviceId をサービス層に渡す）', async () => {
    mocks.deleteCustomLocationType.mockResolvedValue(undefined)

    const res = await DELETE(makeRequest(), mockCtx)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(mocks.deleteCustomLocationType).toHaveBeenCalledWith(
      'org-1',
      'lsvc-1',
      'ltype-1',
      { actorType: 'user', actorId: 'user-1' },
    )
  })

  it('タイプが存在しない場合 404 を返す', async () => {
    const { LocationConfigError } = await import('@seiton/db')
    mocks.deleteCustomLocationType.mockRejectedValue(
      new LocationConfigError('Type not found', 'NOT_FOUND'),
    )

    const res = await DELETE(makeRequest(), mockCtx)
    expect(res.status).toBe(404)
  })

  it('プリセットタイプの場合 400 を返す', async () => {
    const { LocationConfigError } = await import('@seiton/db')
    mocks.deleteCustomLocationType.mockRejectedValue(
      new LocationConfigError('プリセットタイプは削除できません', 'PRESET_IMMUTABLE'),
    )

    const res = await DELETE(makeRequest(), mockCtx)
    expect(res.status).toBe(400)
  })

  it('location で使用中の場合 409 を返す', async () => {
    const { LocationConfigError } = await import('@seiton/db')
    mocks.deleteCustomLocationType.mockRejectedValue(
      new LocationConfigError('使用中', 'IN_USE'),
    )

    const res = await DELETE(makeRequest(), mockCtx)
    expect(res.status).toBe(409)
  })
})
