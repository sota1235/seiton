import { describe, it, expect, vi, beforeEach } from 'vitest'
import { type NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  findFirst: vi.fn(),
  userFindFirst: vi.fn(),
  listScanLogs: vi.fn(),
}))

vi.mock('@/lib/auth', () => ({ auth: mocks.auth }))
vi.mock('@seiton/db', () => ({
  db: {
    query: {
      integrations: { findFirst: mocks.findFirst },
      organizations: { findFirst: vi.fn().mockResolvedValue({ id: 'org-1' }) },
      users: { findFirst: mocks.userFindFirst },
    },
  },
  organizations: { id: 'id' },
  users: { id: 'id' },
  integrations: {},
  listScanLogs: mocks.listScanLogs,
}))
vi.mock('drizzle-orm', () => ({
  isNull: vi.fn(),
  and: (...args: unknown[]) => args,
  eq: (a: unknown, b: unknown) => [a, b],
}))

import { GET } from './route'
import { encodeScanLogCursor } from '@/lib/scan-log-cursor'

const ADMIN_SESSION = { user: { id: 'user-1', organizationId: 'org-1', role: 'admin' } }
const MEMBER_SESSION = { user: { id: 'user-2', organizationId: 'org-1', role: 'member' } }

function makeRequest(url: string): NextRequest {
  return new Request(url) as unknown as NextRequest
}

const mockCtx = { params: Promise.resolve({ id: 'int-1' }) }

describe('GET /api/integrations/[id]/scan-logs', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.userFindFirst.mockResolvedValue({ role: 'admin' })
    mocks.auth.mockResolvedValue(ADMIN_SESSION)
    mocks.findFirst.mockResolvedValue({ id: 'int-1', organizationId: 'org-1' })
    mocks.listScanLogs.mockResolvedValue({ items: [], nextCursor: null })
  })

  it('admin はスキャン履歴を取得できる', async () => {
    mocks.listScanLogs.mockResolvedValue({
      items: [{ id: 'log-1', status: 'success' }],
      nextCursor: null,
    })

    const res = await GET(makeRequest('http://localhost/api/integrations/int-1/scan-logs'), mockCtx)

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.items).toHaveLength(1)
    expect(body.nextCursor).toBeNull()
    expect(mocks.listScanLogs).toHaveBeenCalledWith({
      organizationId: 'org-1',
      integrationId: 'int-1',
      limit: 20,
      cursor: null,
    })
  })

  it('member は閲覧できない（403）', async () => {
    mocks.userFindFirst.mockResolvedValue({ role: 'member' })
    mocks.auth.mockResolvedValue(MEMBER_SESSION)

    const res = await GET(makeRequest('http://localhost/api/integrations/int-1/scan-logs'), mockCtx)

    expect(res.status).toBe(403)
  })

  it('セッションがない場合 401 を返す', async () => {
    mocks.auth.mockResolvedValue(null)

    const res = await GET(makeRequest('http://localhost/api/integrations/int-1/scan-logs'), mockCtx)

    expect(res.status).toBe(401)
  })

  it('存在しないインテグレーションは 404 を返す', async () => {
    mocks.findFirst.mockResolvedValue(undefined)

    const res = await GET(makeRequest('http://localhost/api/integrations/unknown/scan-logs'), {
      params: Promise.resolve({ id: 'unknown' }),
    })

    expect(res.status).toBe(404)
  })

  it('limit と cursor をサービス層へ引き渡し、nextCursor をエンコードして返す', async () => {
    const cursor = { startedAt: new Date('2026-08-22T01:00:00.000Z'), id: 'log-2' }
    const nextCursor = { startedAt: new Date('2026-08-21T01:00:00.000Z'), id: 'log-9' }
    mocks.listScanLogs.mockResolvedValue({ items: [], nextCursor })

    const res = await GET(
      makeRequest(
        `http://localhost/api/integrations/int-1/scan-logs?limit=5&cursor=${encodeScanLogCursor(cursor)}`,
      ),
      mockCtx,
    )

    expect(res.status).toBe(200)
    expect(mocks.listScanLogs).toHaveBeenCalledWith({
      organizationId: 'org-1',
      integrationId: 'int-1',
      limit: 5,
      cursor,
    })
    const body = await res.json()
    expect(body.nextCursor).toBe(encodeScanLogCursor(nextCursor))
  })

  it('不正な cursor は 400 を返す', async () => {
    const res = await GET(
      makeRequest('http://localhost/api/integrations/int-1/scan-logs?cursor=broken'),
      mockCtx,
    )

    expect(res.status).toBe(400)
  })

  it('上限を超える limit は 400 を返す', async () => {
    const res = await GET(
      makeRequest('http://localhost/api/integrations/int-1/scan-logs?limit=100'),
      mockCtx,
    )

    expect(res.status).toBe(400)
  })
})
