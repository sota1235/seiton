import { describe, it, expect, vi, beforeEach } from 'vitest'
import { type NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  getActiveLocationServices: vi.fn(),
}))

vi.mock('@/lib/auth', () => ({ auth: mocks.auth }))
vi.mock('@seiton/db', () => ({
  db: {
    query: {
      organizations: { findFirst: vi.fn().mockResolvedValue({ id: 'org-1' }) },
      users: { findFirst: vi.fn().mockResolvedValue({ role: 'member' }) },
    },
  },
  organizations: { id: 'id' },
  users: { id: 'id' },
  getActiveLocationServices: mocks.getActiveLocationServices,
}))

import { GET } from './route'

const AUTHED_SESSION = { user: { id: 'user-1', organizationId: 'org-1' } }
const mockCtx = { params: Promise.resolve({}) }

function makeRequest(): NextRequest {
  return new Request('http://localhost/api/location-options') as unknown as NextRequest
}

describe('GET /api/location-options', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.auth.mockResolvedValue(AUTHED_SESSION)
  })

  it('セッションがない場合 401 を返す', async () => {
    mocks.auth.mockResolvedValue(null)
    const res = await GET(makeRequest(), mockCtx)
    expect(res.status).toBe(401)
  })

  it('active なサービスとタイプの選択肢を返す（isPreset 以外の内部情報は落とす）', async () => {
    mocks.getActiveLocationServices.mockResolvedValue([
      {
        id: 'lsvc-1',
        name: 'GitHub',
        isPreset: true,
        isActive: true,
        types: [{ id: 'ltype-1', name: 'Repository Secret', isPreset: true }],
      },
    ])

    const res = await GET(makeRequest(), mockCtx)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.services).toEqual([
      {
        id: 'lsvc-1',
        name: 'GitHub',
        isPreset: true,
        types: [{ id: 'ltype-1', name: 'Repository Secret' }],
      },
    ])
  })
})
