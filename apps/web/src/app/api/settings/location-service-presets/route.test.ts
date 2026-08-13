import { describe, it, expect, vi, beforeEach } from 'vitest'
import { type NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  getLocationServicePresets: vi.fn(),
}))

vi.mock('@/lib/auth', () => ({ auth: mocks.auth }))
vi.mock('@seiton/db', () => ({
  db: {
    query: {
      organizations: { findFirst: vi.fn().mockResolvedValue({ id: 'org-1' }) },
      users: { findFirst: vi.fn().mockResolvedValue({ role: 'admin' }) },
    },
  },
  organizations: { id: 'id' },
  users: { id: 'id' },
  getLocationServicePresets: mocks.getLocationServicePresets,
}))

import { GET } from './route'

const AUTHED_SESSION = { user: { id: 'user-1', organizationId: 'org-1' } }
const mockCtx = { params: Promise.resolve({}) }

function makeRequest(): NextRequest {
  return new Request('http://localhost/api/settings/location-service-presets') as unknown as NextRequest
}

describe('GET /api/settings/location-service-presets', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.auth.mockResolvedValue(AUTHED_SESSION)
  })

  it('セッションがない場合 401 を返す', async () => {
    mocks.auth.mockResolvedValue(null)
    const res = await GET(makeRequest(), mockCtx)
    expect(res.status).toBe(401)
  })

  it('プリセット一覧を返す', async () => {
    const presets = [{ id: 'p-1', name: 'GitHub', isActivated: true, types: [] }]
    mocks.getLocationServicePresets.mockResolvedValue(presets)

    const res = await GET(makeRequest(), mockCtx)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.presets).toEqual(presets)
  })
})
