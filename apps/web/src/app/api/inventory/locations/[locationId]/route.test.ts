import { describe, it, expect, vi, beforeEach } from 'vitest'
import { type NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  updateManualLocation: vi.fn(),
  deleteManualLocation: vi.fn(),
  findFirstUser: vi.fn(),
}))

vi.mock('@/lib/auth', () => ({ auth: mocks.auth }))
vi.mock('@seiton/db', () => ({
  db: {
    query: {
      organizations: { findFirst: vi.fn().mockResolvedValue({ id: 'org-1' }) },
      users: { findFirst: mocks.findFirstUser },
    },
  },
  organizations: { id: 'id' },
  users: { id: 'id' },
  updateManualLocation: mocks.updateManualLocation,
  deleteManualLocation: mocks.deleteManualLocation,
  CredentialServiceError: class CredentialServiceError extends Error {
    constructor(message: string, public readonly code: string) {
      super(message)
    }
  },
  ServiceConfigError: class ServiceConfigError extends Error {
    constructor(message: string, public readonly code: string) {
      super(message)
    }
  },
  EnrichmentError: class EnrichmentError extends Error {
    constructor(message: string, public readonly code: string) {
      super(message)
      this.name = 'EnrichmentError'
    }
  },
}))

import { PATCH, DELETE } from './route'
import { CredentialServiceError } from '@seiton/db'

const AUTHED_SESSION = { user: { id: 'user-1', organizationId: 'org-1' } }

function makeRequest(options?: RequestInit): NextRequest {
  return new Request('http://localhost/api/inventory/locations/loc-1', options) as unknown as NextRequest
}

function patchRequest(body: Record<string, unknown>): NextRequest {
  return makeRequest({
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

const mockCtx = { params: Promise.resolve({ locationId: 'loc-1' }) }

describe('PATCH /api/inventory/locations/[locationId]', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.auth.mockResolvedValue(AUTHED_SESSION)
    mocks.findFirstUser.mockResolvedValue({ role: 'admin' })
    mocks.updateManualLocation.mockResolvedValue({ id: 'loc-1', identifier: 'new-key' })
  })

  it('セッションがない場合 401 を返す', async () => {
    mocks.auth.mockResolvedValue(null)

    const res = await PATCH(patchRequest({ identifier: 'new-key' }), mockCtx)

    expect(res.status).toBe(401)
  })

  // admin / member はいずれも inventory:update を持つため、権限のないロールで
  // requirePermission が効いていることを確認する
  it('権限のないロールの場合 403 を返す', async () => {
    mocks.findFirstUser.mockResolvedValue({ role: 'no-permission-role' })

    const res = await PATCH(patchRequest({ identifier: 'new-key' }), mockCtx)

    expect(res.status).toBe(403)
    expect(mocks.updateManualLocation).not.toHaveBeenCalled()
  })

  it('更新項目が空の場合 400 を返す', async () => {
    const res = await PATCH(patchRequest({}), mockCtx)

    expect(res.status).toBe(400)
    expect(mocks.updateManualLocation).not.toHaveBeenCalled()
  })

  it('識別子が長すぎる場合 400 を返す', async () => {
    const res = await PATCH(patchRequest({ identifier: 'a'.repeat(501) }), mockCtx)

    expect(res.status).toBe(400)
  })

  it('Location を更新して 200 を返す', async () => {
    const res = await PATCH(
      patchRequest({ identifier: 'new-key', serviceId: 'lsvc-1', typeId: 'ltype-1', note: 'メモ' }),
      mockCtx,
    )

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.location.identifier).toBe('new-key')
    expect(mocks.updateManualLocation).toHaveBeenCalledWith(
      expect.objectContaining({
        locationId: 'loc-1',
        organizationId: 'org-1',
        updates: { identifier: 'new-key', serviceId: 'lsvc-1', typeId: 'ltype-1', note: 'メモ' },
        actor: { actorType: 'user', actorId: 'user-1' },
      }),
    )
  })

  it('Note を null でクリアできる', async () => {
    const res = await PATCH(patchRequest({ note: null }), mockCtx)

    expect(res.status).toBe(200)
    expect(mocks.updateManualLocation).toHaveBeenCalledWith(
      expect.objectContaining({ updates: { note: null } }),
    )
  })

  it('存在しない場合 404 を返す', async () => {
    mocks.updateManualLocation.mockRejectedValue(
      new CredentialServiceError('Location not found', 'NOT_FOUND'),
    )

    const res = await PATCH(patchRequest({ identifier: 'new-key' }), mockCtx)

    expect(res.status).toBe(404)
  })

  it('識別子が重複する場合 409 を返す', async () => {
    mocks.updateManualLocation.mockRejectedValue(
      new CredentialServiceError('同じ識別子の location が既に存在します', 'DUPLICATE'),
    )

    const res = await PATCH(patchRequest({ identifier: 'new-key' }), mockCtx)

    expect(res.status).toBe(409)
  })

  it('スキャナ由来の Location の場合 400 を返す', async () => {
    mocks.updateManualLocation.mockRejectedValue(
      new CredentialServiceError('スキャナが検出した Location は編集・削除できません', 'SCANNER_MANAGED'),
    )

    const res = await PATCH(patchRequest({ identifier: 'new-key' }), mockCtx)

    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error).toContain('スキャナ')
  })
})

describe('DELETE /api/inventory/locations/[locationId]', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.auth.mockResolvedValue(AUTHED_SESSION)
    mocks.findFirstUser.mockResolvedValue({ role: 'admin' })
    mocks.deleteManualLocation.mockResolvedValue(undefined)
  })

  it('セッションがない場合 401 を返す', async () => {
    mocks.auth.mockResolvedValue(null)

    const res = await DELETE(makeRequest({ method: 'DELETE' }), mockCtx)

    expect(res.status).toBe(401)
  })

  it('権限のないロールの場合 403 を返す', async () => {
    mocks.findFirstUser.mockResolvedValue({ role: 'no-permission-role' })

    const res = await DELETE(makeRequest({ method: 'DELETE' }), mockCtx)

    expect(res.status).toBe(403)
    expect(mocks.deleteManualLocation).not.toHaveBeenCalled()
  })

  it('Location を削除して 200 を返す', async () => {
    const res = await DELETE(makeRequest({ method: 'DELETE' }), mockCtx)

    expect(res.status).toBe(200)
    expect(mocks.deleteManualLocation).toHaveBeenCalledWith(
      expect.objectContaining({
        locationId: 'loc-1',
        organizationId: 'org-1',
        actor: { actorType: 'user', actorId: 'user-1' },
      }),
    )
  })

  it('存在しない場合 404 を返す', async () => {
    mocks.deleteManualLocation.mockRejectedValue(
      new CredentialServiceError('Location not found', 'NOT_FOUND'),
    )

    const res = await DELETE(makeRequest({ method: 'DELETE' }), mockCtx)

    expect(res.status).toBe(404)
  })

  it('スキャナ由来の Location の場合 400 を返す', async () => {
    mocks.deleteManualLocation.mockRejectedValue(
      new CredentialServiceError('スキャナが検出した Location は編集・削除できません', 'SCANNER_MANAGED'),
    )

    const res = await DELETE(makeRequest({ method: 'DELETE' }), mockCtx)

    expect(res.status).toBe(400)
  })
})
