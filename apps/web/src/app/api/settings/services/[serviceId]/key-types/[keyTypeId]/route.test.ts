import { describe, it, expect, vi, beforeEach } from 'vitest'
import { type NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  deleteCustomKeyType: vi.fn(),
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
  deleteCustomKeyType: mocks.deleteCustomKeyType,
  CredentialConfigError: class CredentialConfigError extends Error {
    constructor(message: string, public readonly code: string) {
      super(message)
      this.name = 'CredentialConfigError'
    }
  },
}))

import { DELETE } from './route'

const AUTHED_SESSION = { user: { id: 'user-1', organizationId: 'org-1', role: 'admin' } }
const MEMBER_SESSION = { user: { id: 'user-1', organizationId: 'org-1', role: 'member' } }

function makeDeleteRequest(): NextRequest {
  return new Request('http://localhost/api/settings/services/svc-1/key-types/kt-1', {
    method: 'DELETE',
  }) as unknown as NextRequest
}

function makeMockCtx(serviceId: string, keyTypeId: string) {
  return { params: Promise.resolve({ serviceId, keyTypeId }) }
}

describe('DELETE /api/settings/services/[serviceId]/key-types/[keyTypeId]', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.userFindFirst.mockResolvedValue({ role: 'admin' })
    mocks.auth.mockResolvedValue(AUTHED_SESSION)
  })

  it('セッションがない場合 401 を返す', async () => {
    mocks.auth.mockResolvedValue(null)
    const res = await DELETE(makeDeleteRequest(), makeMockCtx('svc-1', 'kt-1'))
    expect(res.status).toBe(401)
  })

  it('member ロールの場合 403 を返す', async () => {
    mocks.userFindFirst.mockResolvedValue({ role: 'member' })
    mocks.auth.mockResolvedValue(MEMBER_SESSION)
    const res = await DELETE(makeDeleteRequest(), makeMockCtx('svc-1', 'kt-1'))
    expect(res.status).toBe(403)
  })

  it('パラメータのバリデーションエラーの場合 400 を返す', async () => {
    const res = await DELETE(makeDeleteRequest(), makeMockCtx('', 'kt-1'))
    expect(res.status).toBe(400)
  })

  it('カスタムキータイプを削除して success を返す', async () => {
    mocks.deleteCustomKeyType.mockResolvedValue(undefined)

    const res = await DELETE(makeDeleteRequest(), makeMockCtx('svc-1', 'kt-1'))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).toEqual({ success: true })
  })

  it('キータイプが見つからない場合 404 を返す', async () => {
    const { CredentialConfigError } = await import('@seiton/db')
    mocks.deleteCustomKeyType.mockRejectedValue(new CredentialConfigError('見つからない', 'NOT_FOUND'))

    const res = await DELETE(makeDeleteRequest(), makeMockCtx('svc-1', 'kt-1'))
    expect(res.status).toBe(404)
  })

  it('プリセットキータイプの場合 400 を返す', async () => {
    const { CredentialConfigError } = await import('@seiton/db')
    mocks.deleteCustomKeyType.mockRejectedValue(new CredentialConfigError('プリセットは変更不可', 'PRESET_IMMUTABLE'))

    const res = await DELETE(makeDeleteRequest(), makeMockCtx('svc-1', 'kt-1'))
    expect(res.status).toBe(400)
  })

  it('使用中の場合 409 を返す', async () => {
    const { CredentialConfigError } = await import('@seiton/db')
    mocks.deleteCustomKeyType.mockRejectedValue(new CredentialConfigError('使用中', 'IN_USE'))

    const res = await DELETE(makeDeleteRequest(), makeMockCtx('svc-1', 'kt-1'))
    expect(res.status).toBe(409)
  })
})
