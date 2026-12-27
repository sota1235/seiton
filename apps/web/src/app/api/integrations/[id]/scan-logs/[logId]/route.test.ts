import { describe, it, expect, vi, beforeEach } from 'vitest'
import { type NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  userFindFirst: vi.fn(),
  getScanLogDetail: vi.fn(),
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
  getScanLogDetail: mocks.getScanLogDetail,
}))
vi.mock('drizzle-orm', () => ({
  isNull: vi.fn(),
  and: (...args: unknown[]) => args,
  eq: (a: unknown, b: unknown) => [a, b],
}))

import { GET } from './route'

const ADMIN_SESSION = { user: { id: 'user-1', organizationId: 'org-1', role: 'admin' } }
const MEMBER_SESSION = { user: { id: 'user-2', organizationId: 'org-1', role: 'member' } }

function makeRequest(url: string): NextRequest {
  return new Request(url) as unknown as NextRequest
}

const mockCtx = { params: Promise.resolve({ id: 'int-1', logId: 'log-1' }) }

describe('GET /api/integrations/[id]/scan-logs/[logId]', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.userFindFirst.mockResolvedValue({ role: 'admin' })
    mocks.auth.mockResolvedValue(ADMIN_SESSION)
    mocks.getScanLogDetail.mockResolvedValue({
      id: 'log-1',
      status: 'partial',
      entries: [{ sequence: 1, level: 'warn', message: 'project x failed', context: null }],
    })
  })

  it('admin はスキャン実行の詳細を取得できる', async () => {
    const res = await GET(
      makeRequest('http://localhost/api/integrations/int-1/scan-logs/log-1'),
      mockCtx,
    )

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.id).toBe('log-1')
    expect(body.entries).toHaveLength(1)
    expect(mocks.getScanLogDetail).toHaveBeenCalledWith({
      organizationId: 'org-1',
      integrationId: 'int-1',
      scanLogId: 'log-1',
    })
  })

  it('member は閲覧できない（403）', async () => {
    mocks.userFindFirst.mockResolvedValue({ role: 'member' })
    mocks.auth.mockResolvedValue(MEMBER_SESSION)

    const res = await GET(
      makeRequest('http://localhost/api/integrations/int-1/scan-logs/log-1'),
      mockCtx,
    )

    expect(res.status).toBe(403)
  })

  it('セッションがない場合 401 を返す', async () => {
    mocks.auth.mockResolvedValue(null)

    const res = await GET(
      makeRequest('http://localhost/api/integrations/int-1/scan-logs/log-1'),
      mockCtx,
    )

    expect(res.status).toBe(401)
  })

  it('存在しない（他組織を含む）ログは 404 を返す', async () => {
    mocks.getScanLogDetail.mockResolvedValue(null)

    const res = await GET(
      makeRequest('http://localhost/api/integrations/int-1/scan-logs/unknown'),
      { params: Promise.resolve({ id: 'int-1', logId: 'unknown' }) },
    )

    expect(res.status).toBe(404)
  })
})
