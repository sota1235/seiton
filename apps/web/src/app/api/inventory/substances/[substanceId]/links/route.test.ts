import { describe, it, expect, vi, beforeEach } from 'vitest'
import { type NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  linkLocationToSubstance: vi.fn(),
  unlinkLocationFromSubstance: vi.fn(),
}))

vi.mock('@/lib/auth', () => ({ auth: mocks.auth }))
vi.mock('@seiton/db', () => {
  class SubstanceServiceError extends Error {
    constructor(message: string, public readonly code: string) {
      super(message)
      this.name = 'SubstanceServiceError'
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
    eq: vi.fn(),
    linkLocationToSubstance: mocks.linkLocationToSubstance,
    unlinkLocationFromSubstance: mocks.unlinkLocationFromSubstance,
    SubstanceServiceError,
  }
})

import { POST, DELETE } from './route'

const AUTHED_SESSION = { user: { id: 'user-1', organizationId: 'org-1' } }

function makeRequest(url: string, options?: RequestInit): NextRequest {
  return new Request(url, options) as unknown as NextRequest
}

const mockCtx = { params: Promise.resolve({ substanceId: 'sub-1' }) }

describe('POST /api/inventory/substances/[substanceId]/links', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.auth.mockResolvedValue(AUTHED_SESSION)
  })

  it('セッションがない場合 401 を返す', async () => {
    mocks.auth.mockResolvedValue(null)

    const res = await POST(
      makeRequest('http://localhost/api/inventory/substances/sub-1/links', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ locationId: 'loc-1' }),
      }),
      mockCtx,
    )
    expect(res.status).toBe(401)
  })

  it('バリデーションエラーで 400 を返す', async () => {
    const res = await POST(
      makeRequest('http://localhost/api/inventory/substances/sub-1/links', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      }),
      mockCtx,
    )
    expect(res.status).toBe(400)
  })

  it('Substance または Location が見つからない場合 404 を返す', async () => {
    const { SubstanceServiceError } = await import('@seiton/db')
    mocks.linkLocationToSubstance.mockRejectedValue(
      new SubstanceServiceError('Not found', 'NOT_FOUND'),
    )

    const res = await POST(
      makeRequest('http://localhost/api/inventory/substances/sub-1/links', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ locationId: 'loc-1' }),
      }),
      mockCtx,
    )
    expect(res.status).toBe(404)
  })

  it('既にリンク済みの場合 409 を返す', async () => {
    const { SubstanceServiceError } = await import('@seiton/db')
    mocks.linkLocationToSubstance.mockRejectedValue(
      new SubstanceServiceError('Already linked', 'ALREADY_LINKED'),
    )

    const res = await POST(
      makeRequest('http://localhost/api/inventory/substances/sub-1/links', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ locationId: 'loc-1' }),
      }),
      mockCtx,
    )
    expect(res.status).toBe(409)
  })

  it('正常にリンクを作成して 201 を返す', async () => {
    mocks.linkLocationToSubstance.mockResolvedValue(undefined)

    const res = await POST(
      makeRequest('http://localhost/api/inventory/substances/sub-1/links', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ locationId: 'loc-1' }),
      }),
      mockCtx,
    )
    expect(res.status).toBe(201)

    const body = await res.json()
    expect(body.success).toBe(true)
    expect(mocks.linkLocationToSubstance).toHaveBeenCalledWith(
      expect.objectContaining({
        substanceId: 'sub-1',
        locationId: 'loc-1',
        organizationId: 'org-1',
      }),
    )
  })
})

describe('DELETE /api/inventory/substances/[substanceId]/links', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.auth.mockResolvedValue(AUTHED_SESSION)
  })

  it('セッションがない場合 401 を返す', async () => {
    mocks.auth.mockResolvedValue(null)

    const res = await DELETE(
      makeRequest('http://localhost/api/inventory/substances/sub-1/links', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ locationId: 'loc-1' }),
      }),
      mockCtx,
    )
    expect(res.status).toBe(401)
  })

  it('バリデーションエラーで 400 を返す', async () => {
    const res = await DELETE(
      makeRequest('http://localhost/api/inventory/substances/sub-1/links', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      }),
      mockCtx,
    )
    expect(res.status).toBe(400)
  })

  it('リンクが見つからない場合 404 を返す', async () => {
    const { SubstanceServiceError } = await import('@seiton/db')
    mocks.unlinkLocationFromSubstance.mockRejectedValue(
      new SubstanceServiceError('Not found', 'NOT_FOUND'),
    )

    const res = await DELETE(
      makeRequest('http://localhost/api/inventory/substances/sub-1/links', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ locationId: 'loc-1' }),
      }),
      mockCtx,
    )
    expect(res.status).toBe(404)
  })

  it('正常にリンクを削除して 200 を返す', async () => {
    mocks.unlinkLocationFromSubstance.mockResolvedValue(undefined)

    const res = await DELETE(
      makeRequest('http://localhost/api/inventory/substances/sub-1/links', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ locationId: 'loc-1' }),
      }),
      mockCtx,
    )
    expect(res.status).toBe(200)

    const body = await res.json()
    expect(body.success).toBe(true)
    expect(mocks.unlinkLocationFromSubstance).toHaveBeenCalledWith(
      expect.objectContaining({
        substanceId: 'sub-1',
        locationId: 'loc-1',
        organizationId: 'org-1',
      }),
    )
  })
})
