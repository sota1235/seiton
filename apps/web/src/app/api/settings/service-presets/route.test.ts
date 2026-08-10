import { describe, it, expect, vi, beforeEach } from 'vitest'
import { type NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  usersFindFirst: vi.fn(),
  organizationsFindFirst: vi.fn(),
  getServicePresets: vi.fn(),
}))

vi.mock('@/lib/auth', () => ({ auth: mocks.auth }))
vi.mock('@seiton/db', () => ({
  db: {
    query: {
      organizations: { findFirst: mocks.organizationsFindFirst },
      users: { findFirst: mocks.usersFindFirst },
    },
  },
  organizations: { id: 'id' },
  users: { id: 'id' },
  getServicePresets: mocks.getServicePresets,
}))

import { GET } from './route'

const AUTHED_SESSION = { user: { id: 'user-1', organizationId: 'org-1' } }
const mockCtx = { params: Promise.resolve({}) }

function makeRequest(): NextRequest {
  return new Request('http://localhost/api/settings/service-presets') as unknown as NextRequest
}

describe('GET /api/settings/service-presets', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.auth.mockResolvedValue(AUTHED_SESSION)
    mocks.organizationsFindFirst.mockResolvedValue({ id: 'org-1' })
    mocks.usersFindFirst.mockResolvedValue({ role: 'member' })
    mocks.getServicePresets.mockResolvedValue([])
  })

  it('未認証の場合 401 を返す', async () => {
    mocks.auth.mockResolvedValue(null)

    const res = await GET(makeRequest(), mockCtx)

    expect(res.status).toBe(401)
    expect(mocks.getServicePresets).not.toHaveBeenCalled()
  })

  it('プリセット一覧を返す', async () => {
    mocks.getServicePresets.mockResolvedValue([
      { id: 'preset-1', name: 'GitHub', isActive: true },
      { id: 'preset-2', name: 'Google Cloud', isActive: false },
    ])

    const res = await GET(makeRequest(), mockCtx)

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.presets).toHaveLength(2)
    expect(body.presets[0].name).toBe('GitHub')
  })

  it('呼び出し元の organizationId を渡す', async () => {
    await GET(makeRequest(), mockCtx)

    expect(mocks.getServicePresets).toHaveBeenCalledWith('org-1')
  })
})
