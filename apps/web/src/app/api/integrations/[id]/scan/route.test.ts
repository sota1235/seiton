import { describe, it, expect, vi, beforeEach } from 'vitest'
import { type NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  findFirst: vi.fn(),
  runScan: vi.fn(),
  runRiskAssessment: vi.fn(),
  userFindFirst: vi.fn(),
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
  and: (...args: unknown[]) => args,
  eq: (a: unknown, b: unknown) => [a, b],
}))
vi.mock('@seiton/scanner', () => ({ runScan: mocks.runScan }))
vi.mock('@seiton/risk-assessment', () => ({ runRiskAssessment: mocks.runRiskAssessment }))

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
    mocks.findFirst.mockResolvedValue({ id: 'int-1', organizationId: 'org-1' })
    mocks.runScan.mockResolvedValue(undefined)
    mocks.runRiskAssessment.mockResolvedValue(undefined)
  })

  it('admin はスキャンを実行できる', async () => {
    const res = await POST(makeRequest('http://localhost/api/integrations/int-1/scan'), mockCtx)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).toEqual({ ok: true })
  })

  it('手動実行として実行ユーザーを scan_logs に記録する', async () => {
    await POST(makeRequest('http://localhost/api/integrations/int-1/scan'), mockCtx)
    expect(mocks.runScan).toHaveBeenCalledWith('int-1', 'org-1', {
      trigger: 'manual',
      triggeredBy: 'user-1',
    })
  })

  it('member はスキャンを実行できない（403）', async () => {
    mocks.userFindFirst.mockResolvedValue({ role: 'member' })
    mocks.auth.mockResolvedValue(MEMBER_SESSION)
    const res = await POST(makeRequest('http://localhost/api/integrations/int-1/scan'), mockCtx)
    expect(res.status).toBe(403)
  })

  it('セッションがない場合 401 を返す', async () => {
    mocks.auth.mockResolvedValue(null)
    const res = await POST(makeRequest('http://localhost/api/integrations/int-1/scan'), mockCtx)
    expect(res.status).toBe(401)
  })
})
