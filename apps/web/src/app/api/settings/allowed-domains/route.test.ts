import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => {
  class OrganizationServiceError extends Error {
    constructor(message: string, public readonly code: string) {
      super(message)
    }
  }
  return { auth: vi.fn(), usersFindFirst: vi.fn(), updateAllowedDomains: vi.fn(), OrganizationServiceError }
})

vi.mock('@/lib/auth', () => ({ auth: mocks.auth }))
vi.mock('@seiton/db', () => ({
  db: {
    query: {
      organizations: { findFirst: vi.fn().mockResolvedValue({ id: 'org-1' }) },
      users: { findFirst: mocks.usersFindFirst },
    },
  },
  organizations: { id: 'id' },
  users: { id: 'id' },
  assertValidActor: vi.fn(),
  OrganizationServiceError: mocks.OrganizationServiceError,
  updateAllowedDomains: mocks.updateAllowedDomains,
}))

import { PUT } from './route'

const put = (body: unknown) =>
  PUT(
    new Request('http://localhost/api/settings/allowed-domains', {
      method: 'PUT',
      body: JSON.stringify(body),
    }) as unknown as NextRequest,
    { params: Promise.resolve({}) },
  )

beforeEach(() => {
  vi.clearAllMocks()
  mocks.auth.mockResolvedValue({ user: { id: 'user-1', organizationId: 'org-1' } })
  mocks.usersFindFirst.mockResolvedValue({ role: 'admin' })
})

describe('PUT /api/settings/allowed-domains', () => {
  it('admin は、自分の組織の許可するドメインを、形をそろえて保存できる', async () => {
    const res = await put({ domains: ['@Example.com', ''] })
    expect(await res.json()).toEqual({ domains: ['example.com'] })
    expect(mocks.updateAllowedDomains).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: 'org-1', domains: ['example.com'] }),
    )
  })

  it.each([[['gmail.com']], [['foo']], ['example.com']])('正しくない値（%s）は 400', async (domains) => {
    expect((await put({ domains })).status).toBe(400)
    expect(mocks.updateAllowedDomains).not.toHaveBeenCalled()
  })

  it('ほかの組織のドメインなら 409', async () => {
    mocks.updateAllowedDomains.mockRejectedValue(new mocks.OrganizationServiceError('理由', 'DOMAIN_TAKEN'))
    const res = await put({ domains: ['example.com'] })
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: '理由', code: 'DOMAIN_TAKEN' })
  })

  it('member は変更できない', async () => {
    mocks.usersFindFirst.mockResolvedValue({ role: 'member' })
    expect((await put({ domains: [] })).status).toBe(403)
    expect(mocks.updateAllowedDomains).not.toHaveBeenCalled()
  })
})
