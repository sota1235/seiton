import { describe, it, expect, vi, beforeEach } from 'vitest'
import { type NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  setCredentialPlannedAction: vi.fn(),
}))

vi.mock('@/lib/auth', () => ({ auth: mocks.auth }))
vi.mock('@seiton/db', () => {
  class CredentialServiceError extends Error {
    constructor(message: string, public readonly code: string) {
      super(message)
      this.name = 'CredentialServiceError'
    }
  }
  class EnrichmentError extends Error {
    constructor(message: string, public readonly code: string) {
      super(message)
      this.name = 'EnrichmentError'
    }
  }
  class ServiceConfigError extends Error {
    constructor(message: string, public readonly code: string) {
      super(message)
      this.name = 'ServiceConfigError'
    }
  }
  return {
    db: {
      query: {
        organizations: { findFirst: vi.fn().mockResolvedValue({ id: 'org-1' }) },
        users: { findFirst: vi.fn().mockResolvedValue({ role: 'admin' }) },
      },
    },
    organizations: { id: 'id' },
    users: { id: 'id' },
    setCredentialPlannedAction: mocks.setCredentialPlannedAction,
    CredentialServiceError,
    EnrichmentError,
    ServiceConfigError,
  }
})

import { POST } from './route'

const AUTHED_SESSION = { user: { id: 'user-1', organizationId: 'org-1' } }

function post(body: unknown): NextRequest {
  return new Request('http://localhost/api/inventory/credentials/cred-1/planned-action', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }) as unknown as NextRequest
}

const ctx = { params: Promise.resolve({ credentialId: 'cred-1' }) }

describe('POST /api/inventory/credentials/[credentialId]/planned-action', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.auth.mockResolvedValue(AUTHED_SESSION)
    mocks.setCredentialPlannedAction.mockResolvedValue(undefined)
  })

  it('メモ付きで廃止予定を宣言する（前後の空白は除去）', async () => {
    const res = await POST(post({ plannedAction: 'revoke', note: '  移行後に失効させる  ' }), ctx)

    expect(res.status).toBe(200)
    expect(mocks.setCredentialPlannedAction).toHaveBeenCalledWith(
      expect.objectContaining({
        credentialId: 'cred-1',
        organizationId: 'org-1',
        plannedAction: 'revoke',
        note: '移行後に失効させる',
      }),
    )
  })

  it('空白のみのメモは null（メモなし）として渡す', async () => {
    const res = await POST(post({ plannedAction: 'revoke', note: '   ' }), ctx)

    expect(res.status).toBe(200)
    expect(mocks.setCredentialPlannedAction).toHaveBeenCalledWith(
      expect.objectContaining({ plannedAction: 'revoke', note: null }),
    )
  })

  it('note を省略した場合はサービス層に渡さない（既存メモを維持する）', async () => {
    const res = await POST(post({ plannedAction: 'revoke' }), ctx)

    expect(res.status).toBe(200)
    const params = mocks.setCredentialPlannedAction.mock.calls[0]![0]
    expect(params).not.toHaveProperty('note')
  })

  it('null で宣言を取り消す', async () => {
    const res = await POST(post({ plannedAction: null }), ctx)

    expect(res.status).toBe(200)
    expect(mocks.setCredentialPlannedAction).toHaveBeenCalledWith(
      expect.objectContaining({ plannedAction: null }),
    )
  })

  it('不正な plannedAction や上限超過のメモは 400', async () => {
    expect((await POST(post({ plannedAction: 'delete' }), ctx)).status).toBe(400)
    expect((await POST(post({ plannedAction: 'revoke', note: 'x'.repeat(501) }), ctx)).status).toBe(400)
    expect(mocks.setCredentialPlannedAction).not.toHaveBeenCalled()
  })

  it('サービス層のエラーコードを HTTP ステータスと code に変換する', async () => {
    const { CredentialServiceError } = await import('@seiton/db')
    mocks.setCredentialPlannedAction.mockRejectedValueOnce(
      new CredentialServiceError('アーカイブ済みには設定できません', 'ARCHIVED'),
    )

    const res = await POST(post({ plannedAction: 'revoke' }), ctx)

    expect(res.status).toBe(409)
    expect(await res.json()).toMatchObject({ code: 'ARCHIVED' })
  })

  it('未認証は 401', async () => {
    mocks.auth.mockResolvedValue(null)

    const res = await POST(post({ plannedAction: 'revoke' }), ctx)

    expect(res.status).toBe(401)
  })
})
