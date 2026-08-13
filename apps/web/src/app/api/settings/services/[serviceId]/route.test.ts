import { describe, it, expect, vi, beforeEach } from 'vitest'
import { type NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  renameCustomService: vi.fn(),
  deleteCustomService: vi.fn(),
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
  renameCustomService: mocks.renameCustomService,
  deleteCustomService: mocks.deleteCustomService,
  ServiceConfigError: class ServiceConfigError extends Error {
    constructor(message: string, public readonly code: string) {
      super(message)
      this.name = 'ServiceConfigError'
    }
  },
}))

import { PATCH, DELETE } from './route'

const AUTHED_SESSION = { user: { id: 'user-1', organizationId: 'org-1', role: 'admin' } }
const MEMBER_SESSION = { user: { id: 'user-1', organizationId: 'org-1', role: 'member' } }

function makePatchRequest(body: unknown): NextRequest {
  return new Request('http://localhost/api/settings/services/svc-1', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }) as unknown as NextRequest
}

function makeDeleteRequest(): NextRequest {
  return new Request('http://localhost/api/settings/services/svc-1', {
    method: 'DELETE',
  }) as unknown as NextRequest
}

function makeMockCtx(serviceId: string) {
  return { params: Promise.resolve({ serviceId }) }
}

describe('PATCH /api/settings/services/[serviceId]', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.userFindFirst.mockResolvedValue({ role: 'admin' })
    mocks.auth.mockResolvedValue(AUTHED_SESSION)
  })

  it('member ロールの場合 403 を返す', async () => {
    mocks.userFindFirst.mockResolvedValue({ role: 'member' })
    mocks.auth.mockResolvedValue(MEMBER_SESSION)
    const res = await PATCH(makePatchRequest({ name: 'New' }), makeMockCtx('svc-1'))
    expect(res.status).toBe(403)
  })

  it('バリデーションエラーの場合 400 を返す', async () => {
    const res = await PATCH(makePatchRequest({ name: '' }), makeMockCtx('svc-1'))
    expect(res.status).toBe(400)
  })

  it('サービス名を変更して返す', async () => {
    mocks.renameCustomService.mockResolvedValue({ id: 'svc-1', name: 'New' })

    const res = await PATCH(makePatchRequest({ name: 'New' }), makeMockCtx('svc-1'))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.service).toEqual({ id: 'svc-1', name: 'New' })
  })

  it('プリセットサービスの場合 400 を返す', async () => {
    const { ServiceConfigError } = await import('@seiton/db')
    mocks.renameCustomService.mockRejectedValue(
      new ServiceConfigError('プリセットサービスは変更できません', 'PRESET_IMMUTABLE'),
    )

    const res = await PATCH(makePatchRequest({ name: 'New' }), makeMockCtx('svc-1'))
    expect(res.status).toBe(400)
  })

  it('同名サービスが存在する場合 409 を返す', async () => {
    const { ServiceConfigError } = await import('@seiton/db')
    mocks.renameCustomService.mockRejectedValue(
      new ServiceConfigError('重複', 'DUPLICATE'),
    )

    const res = await PATCH(makePatchRequest({ name: 'New' }), makeMockCtx('svc-1'))
    expect(res.status).toBe(409)
  })
})

describe('DELETE /api/settings/services/[serviceId]', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.userFindFirst.mockResolvedValue({ role: 'admin' })
    mocks.auth.mockResolvedValue(AUTHED_SESSION)
  })

  it('セッションがない場合 401 を返す', async () => {
    mocks.auth.mockResolvedValue(null)
    const res = await DELETE(makeDeleteRequest(), makeMockCtx('svc-1'))
    expect(res.status).toBe(401)
  })

  it('member ロールの場合 403 を返す', async () => {
    mocks.userFindFirst.mockResolvedValue({ role: 'member' })
    mocks.auth.mockResolvedValue(MEMBER_SESSION)
    const res = await DELETE(makeDeleteRequest(), makeMockCtx('svc-1'))
    expect(res.status).toBe(403)
  })

  it('パラメータのバリデーションエラーの場合 400 を返す', async () => {
    const res = await DELETE(makeDeleteRequest(), makeMockCtx(''))
    expect(res.status).toBe(400)
  })

  it('カスタムサービスを削除して success を返す', async () => {
    mocks.deleteCustomService.mockResolvedValue(undefined)

    const res = await DELETE(makeDeleteRequest(), makeMockCtx('svc-1'))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).toEqual({ success: true })
  })

  it('サービスが見つからない場合 404 を返す', async () => {
    const { ServiceConfigError } = await import('@seiton/db')
    mocks.deleteCustomService.mockRejectedValue(new ServiceConfigError('見つからない', 'NOT_FOUND'))

    const res = await DELETE(makeDeleteRequest(), makeMockCtx('svc-1'))
    expect(res.status).toBe(404)
  })

  it('プリセットサービスの場合 400 を返す', async () => {
    const { ServiceConfigError } = await import('@seiton/db')
    mocks.deleteCustomService.mockRejectedValue(new ServiceConfigError('プリセットは変更不可', 'PRESET_IMMUTABLE'))

    const res = await DELETE(makeDeleteRequest(), makeMockCtx('svc-1'))
    expect(res.status).toBe(400)
  })

  it('使用中の場合 409 を返す', async () => {
    const { ServiceConfigError } = await import('@seiton/db')
    mocks.deleteCustomService.mockRejectedValue(new ServiceConfigError('使用中', 'IN_USE'))

    const res = await DELETE(makeDeleteRequest(), makeMockCtx('svc-1'))
    expect(res.status).toBe(409)
  })
})
