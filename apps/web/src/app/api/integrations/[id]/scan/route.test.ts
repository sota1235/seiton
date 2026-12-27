import { describe, it, expect, vi, beforeEach } from 'vitest'
import { type NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  findFirst: vi.fn(),
  requestScan: vi.fn(),
  getScanQueue: vi.fn(),
  userFindFirst: vi.fn(),
  queue: { kind: 'queue' },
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
}))
vi.mock('drizzle-orm', () => ({
  isNull: vi.fn(),
  and: (...args: unknown[]) => args,
  eq: (a: unknown, b: unknown) => [a, b],
}))
vi.mock('@seiton/queue', () => ({
  getScanQueue: mocks.getScanQueue,
  requestScan: mocks.requestScan,
}))

import { POST } from './route'

const ADMIN_SESSION = { user: { id: 'user-1', organizationId: 'org-1', role: 'admin' } }
const MEMBER_SESSION = { user: { id: 'user-2', organizationId: 'org-1', role: 'member' } }

function makeRequest(url: string): NextRequest {
  return new Request(url, { method: 'POST' }) as unknown as NextRequest
}

const mockCtx = { params: Promise.resolve({ id: 'int-1' }) }

describe('POST /api/integrations/[id]/scan', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.userFindFirst.mockResolvedValue({ role: 'admin' })
    mocks.auth.mockResolvedValue(ADMIN_SESSION)
    mocks.findFirst.mockResolvedValue({ id: 'int-1', organizationId: 'org-1', type: 'github' })
    mocks.getScanQueue.mockResolvedValue(mocks.queue)
    mocks.requestScan.mockResolvedValue({ status: 'queued', scanLogId: 'log-1' })
  })

  it('admin はスキャンを開始でき、ジョブ投入後に 202 を返す', async () => {
    const res = await POST(makeRequest('http://localhost/api/integrations/int-1/scan'), mockCtx)
    expect(res.status).toBe(202)
    const body = await res.json()
    expect(body).toEqual({ ok: true, scanLogId: 'log-1' })
    expect(mocks.requestScan).toHaveBeenCalledWith(mocks.queue, {
      integrationId: 'int-1',
      organizationId: 'org-1',
      trigger: 'manual',
      triggeredBy: 'user-1',
    })
  })

  it('進行中のスキャンがある場合 409 を返す', async () => {
    mocks.requestScan.mockResolvedValue({ status: 'already_active', scanLogId: 'log-0' })
    const res = await POST(makeRequest('http://localhost/api/integrations/int-1/scan'), mockCtx)
    expect(res.status).toBe(409)
    const body = await res.json()
    expect(body).toEqual({ error: 'スキャンは既に実行中です' })
  })

  it('ジョブ投入に失敗した場合 500 を返す', async () => {
    mocks.requestScan.mockRejectedValue(new Error('enqueue failed'))
    const res = await POST(makeRequest('http://localhost/api/integrations/int-1/scan'), mockCtx)
    expect(res.status).toBe(500)
    const body = await res.json()
    expect(body).toEqual({ error: 'enqueue failed' })
  })

  it('手動実行として実行ユーザーをジョブ投入に引き継ぐ', async () => {
    await POST(makeRequest('http://localhost/api/integrations/int-1/scan'), mockCtx)
    expect(mocks.requestScan).toHaveBeenCalledWith(
      mocks.queue,
      expect.objectContaining({ trigger: 'manual', triggeredBy: 'user-1' }),
    )
  })

  it('member はスキャンを実行できない（403）', async () => {
    mocks.userFindFirst.mockResolvedValue({ role: 'member' })
    mocks.auth.mockResolvedValue(MEMBER_SESSION)
    const res = await POST(makeRequest('http://localhost/api/integrations/int-1/scan'), mockCtx)
    expect(res.status).toBe(403)
    expect(mocks.requestScan).not.toHaveBeenCalled()
  })

  it('セッションがない場合 401 を返す', async () => {
    mocks.auth.mockResolvedValue(null)
    const res = await POST(makeRequest('http://localhost/api/integrations/int-1/scan'), mockCtx)
    expect(res.status).toBe(401)
  })

  it('別組織のインテグレーションは 404 を返す', async () => {
    mocks.findFirst.mockResolvedValue(undefined)
    const res = await POST(makeRequest('http://localhost/api/integrations/int-1/scan'), mockCtx)
    expect(res.status).toBe(404)
    expect(mocks.requestScan).not.toHaveBeenCalled()
  })

  it('スキャンしない種別（GitHub Issues）は 400 を返す', async () => {
    mocks.findFirst.mockResolvedValue({ id: 'int-1', organizationId: 'org-1', type: 'github_issues' })
    const res = await POST(makeRequest('http://localhost/api/integrations/int-1/scan'), mockCtx)
    expect(res.status).toBe(400)
    expect(mocks.requestScan).not.toHaveBeenCalled()
  })
})
