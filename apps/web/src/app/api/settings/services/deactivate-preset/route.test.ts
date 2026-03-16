import { describe, it, expect, vi, beforeEach } from 'vitest'
import { type NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  deactivatePreset: vi.fn(),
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
  deactivatePreset: mocks.deactivatePreset,
  CredentialConfigError: class CredentialConfigError extends Error {
    constructor(message: string, public readonly code: string) {
      super(message)
      this.name = 'CredentialConfigError'
    }
  },
}))

import { POST } from './route'

const AUTHED_SESSION = { user: { id: 'user-1', organizationId: 'org-1', role: 'admin' } }
const MEMBER_SESSION = { user: { id: 'user-1', organizationId: 'org-1', role: 'member' } }
const mockCtx = { params: Promise.resolve({}) }

function makePostRequest(body: unknown): NextRequest {
  return new Request('http://localhost/api/settings/services/deactivate-preset', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }) as unknown as NextRequest
}

describe('POST /api/settings/services/deactivate-preset', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.userFindFirst.mockResolvedValue({ role: 'admin' })
    mocks.auth.mockResolvedValue(AUTHED_SESSION)
  })

  it('セッションがない場合 401 を返す', async () => {
    mocks.auth.mockResolvedValue(null)
    const res = await POST(makePostRequest({ serviceId: 'svc-1' }), mockCtx)
    expect(res.status).toBe(401)
  })

  it('member ロールの場合 403 を返す', async () => {
    mocks.userFindFirst.mockResolvedValue({ role: 'member' })
    mocks.auth.mockResolvedValue(MEMBER_SESSION)
    const res = await POST(makePostRequest({ serviceId: 'svc-1' }), mockCtx)
    expect(res.status).toBe(403)
  })

  it('バリデーションエラーの場合 400 を返す', async () => {
    const res = await POST(makePostRequest({ serviceId: '' }), mockCtx)
    expect(res.status).toBe(400)
  })

  it('プリセットを無効化して success を返す', async () => {
    mocks.deactivatePreset.mockResolvedValue(undefined)

    const res = await POST(makePostRequest({ serviceId: 'svc-1' }), mockCtx)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).toEqual({ success: true })
  })

  it('サービスが見つからない場合 404 を返す', async () => {
    const { CredentialConfigError } = await import('@seiton/db')
    mocks.deactivatePreset.mockRejectedValue(new CredentialConfigError('見つからない', 'NOT_FOUND'))

    const res = await POST(makePostRequest({ serviceId: 'svc-1' }), mockCtx)
    expect(res.status).toBe(404)
  })

  it('使用中の場合 409 を返す', async () => {
    const { CredentialConfigError } = await import('@seiton/db')
    mocks.deactivatePreset.mockRejectedValue(new CredentialConfigError('使用中', 'IN_USE'))

    const res = await POST(makePostRequest({ serviceId: 'svc-1' }), mockCtx)
    expect(res.status).toBe(409)
  })
})
