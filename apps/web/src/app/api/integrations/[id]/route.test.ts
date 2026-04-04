import { describe, it, expect, vi, beforeEach } from 'vitest'
import { type NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  dbDelete: vi.fn(),
  dbTransaction: vi.fn(),
  userFindFirst: vi.fn(),
  deleteCredential: vi.fn(),
}))

vi.mock('@/lib/auth', () => ({ auth: mocks.auth }))
vi.mock('@seiton/db', () => ({
  db: {
    delete: mocks.dbDelete,
    transaction: mocks.dbTransaction,
    query: {
      organizations: { findFirst: vi.fn().mockResolvedValue({ id: 'org-1' }) },
      users: { findFirst: mocks.userFindFirst },
    },
  },
  organizations: { id: 'id' },
  users: { id: 'id' },
  integrations: {},
  identityLocations: { integrationId: 'integrationId' },
  scanLogs: { integrationId: 'integrationId' },
}))
vi.mock('drizzle-orm', () => ({
  and: (...args: unknown[]) => args,
  eq: (a: unknown, b: unknown) => [a, b],
}))
vi.mock('@seiton/credentials-db', () => ({
  deleteCredential: mocks.deleteCredential,
}))

import { DELETE } from './route'

const ADMIN_SESSION = { user: { id: 'user-1', organizationId: 'org-1', role: 'admin' } }
const MEMBER_SESSION = { user: { id: 'user-2', organizationId: 'org-1', role: 'member' } }

function makeRequest(url: string): NextRequest {
  return new Request(url, { method: 'DELETE' }) as unknown as NextRequest
}

const mockCtx = { params: Promise.resolve({ id: 'int-1' }) }

describe('DELETE /api/integrations/[id]', () => {
  const returning = vi.fn()

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.userFindFirst.mockResolvedValue({ role: 'admin' })
    mocks.auth.mockResolvedValue(ADMIN_SESSION)
    mocks.deleteCredential.mockResolvedValue(undefined)
    returning.mockResolvedValue([{ id: 'int-1' }])
    mocks.dbDelete.mockReturnValue({
      where: () => ({ returning }),
    })
    mocks.dbTransaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) => {
      const txDelete = vi.fn().mockReturnValue({ where: vi.fn() })
      returning.mockResolvedValue([{ id: 'int-1' }])
      txDelete.mockReturnValueOnce({ where: vi.fn() }) // identityLocations
      txDelete.mockReturnValueOnce({ where: vi.fn() }) // scanLogs
      txDelete.mockReturnValueOnce({ where: () => ({ returning }) }) // integrations
      return fn({ delete: txDelete })
    })
  })

  it('admin はインテグレーションを削除できる', async () => {
    const res = await DELETE(makeRequest('http://localhost/api/integrations/int-1'), mockCtx)
    expect(res.status).toBe(204)
  })

  it('member はインテグレーションを削除できない（403）', async () => {
    mocks.userFindFirst.mockResolvedValue({ role: 'member' })
    mocks.auth.mockResolvedValue(MEMBER_SESSION)
    const res = await DELETE(makeRequest('http://localhost/api/integrations/int-1'), mockCtx)
    expect(res.status).toBe(403)
  })

  it('セッションがない場合 401 を返す', async () => {
    mocks.auth.mockResolvedValue(null)
    const res = await DELETE(makeRequest('http://localhost/api/integrations/int-1'), mockCtx)
    expect(res.status).toBe(401)
  })
})
