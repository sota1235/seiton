import { describe, it, expect, vi, beforeEach } from 'vitest'
import { type NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  dbTransaction: vi.fn(),
  userFindFirst: vi.fn(),
  deleteCredential: vi.fn(),
}))

vi.mock('@/lib/auth', () => ({ auth: mocks.auth }))
vi.mock('@seiton/db', () => ({
  db: {
    transaction: mocks.dbTransaction,
    query: {
      organizations: { findFirst: vi.fn().mockResolvedValue({ id: 'org-1' }) },
      users: { findFirst: mocks.userFindFirst },
    },
  },
  organizations: { id: 'id' },
  users: { id: 'id' },
  integrations: { id: 'id' },
  identityLocations: { id: 'id', integrationId: 'integrationId' },
  identityCredentials: { id: 'id' },
  nhiLinks: { locationId: 'locationId', credentialId: 'credentialId' },
  scanLogs: { integrationId: 'integrationId' },
  locationAdmins: { locationId: 'locationId' },
  credentialAdmins: { credentialId: 'credentialId' },
}))
vi.mock('drizzle-orm', () => ({
  and: (...args: unknown[]) => args,
  eq: (a: unknown, b: unknown) => [a, b],
  inArray: (a: unknown, b: unknown) => [a, b],
}))
vi.mock('@seiton/credentials-db', () => ({
  deleteCredential: mocks.deleteCredential,
}))

import { DELETE } from './route'

const ADMIN_SESSION = { user: { id: 'user-1', organizationId: 'org-1', role: 'admin' } }
const MEMBER_SESSION = { user: { id: 'user-2', organizationId: 'org-1', role: 'member' } }

function makeRequest(url: string): NextRequest {
  const req = new Request(url, { method: 'DELETE' }) as unknown as NextRequest
  Object.defineProperty(req, 'nextUrl', { value: new URL(url), writable: false })
  return req
}

const mockCtx = { params: Promise.resolve({ id: 'int-1' }) }

function makeTxMock(locationIds: string[] = [], credentialIds: string[] = []) {
  const returning = vi.fn().mockResolvedValue([{ id: 'int-1' }])
  const tx = {
    select: vi.fn().mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn()
          .mockResolvedValueOnce(locationIds.map((id) => ({ id })))         // identity_locations select
          .mockResolvedValueOnce(credentialIds.map((id) => ({ credentialId: id }))), // nhi_links select
      }),
    }),
    delete: vi.fn().mockReturnValue({ where: vi.fn() }),
  }
  // integrations delete returns with .returning()
  tx.delete.mockReturnValue({ where: vi.fn().mockReturnValue({ returning }) })
  return { tx, returning }
}

describe('DELETE /api/integrations/[id]', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.userFindFirst.mockResolvedValue({ role: 'admin' })
    mocks.auth.mockResolvedValue(ADMIN_SESSION)
    mocks.deleteCredential.mockResolvedValue(undefined)
  })

  it('admin は���ンテグレーショ��を削除できる', async () => {
    const { tx } = makeTxMock()
    mocks.dbTransaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) => fn(tx))

    const res = await DELETE(makeRequest('http://localhost/api/integrations/int-1'), mockCtx)
    expect(res.status).toBe(204)
  })

  it('deleteAssociatedData=true の場合、関連 credential も���除される', async () => {
    const { tx } = makeTxMock(['loc-1'], ['cred-1'])
    mocks.dbTransaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) => fn(tx))

    const res = await DELETE(
      makeRequest('http://localhost/api/integrations/int-1?deleteAssociatedData=true'),
      mockCtx,
    )
    expect(res.status).toBe(204)
    // credential_admins, location_admins, nhi_links, identity_credentials, identity_locations, scan_logs, integrations = 7 delete calls
    expect(tx.delete).toHaveBeenCalledTimes(7)
  })

  it('deleteAssociatedData なしの場合、credential は保持される', async () => {
    const { tx } = makeTxMock(['loc-1'], [])
    mocks.dbTransaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) => fn(tx))

    const res = await DELETE(makeRequest('http://localhost/api/integrations/int-1'), mockCtx)
    expect(res.status).toBe(204)
    // location_admins, nhi_links, identity_locations, scan_logs, integrations = 5 delete calls
    expect(tx.delete).toHaveBeenCalledTimes(5)
  })

  it('member はインテグ��ーションを削除で��ない（403）', async () => {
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
