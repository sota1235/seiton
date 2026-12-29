import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  usersFindFirst: vi.fn(),
  importLeakFindings: vi.fn(),
  authenticateApiToken: vi.fn(),
}))

vi.mock('@/lib/auth', () => ({ auth: mocks.auth }))
vi.mock('@seiton/db', () => ({
  assertValidActor: vi.fn(),
  authenticateApiToken: mocks.authenticateApiToken,
  importLeakFindings: mocks.importLeakFindings,
  organizations: { id: 'organizations.id' },
  users: { id: 'users.id', organizationId: 'users.organization_id', role: 'users.role', removedAt: 'users.removed_at' },
  db: {
    query: {
      organizations: { findFirst: vi.fn().mockResolvedValue({ id: 'org-1' }) },
      users: { findFirst: mocks.usersFindFirst },
    },
  },
}))

import { POST } from './route'

const finding = {
  kind: 'aws_access_key',
  identifier: `AKIA${'A'.repeat(16)}`,
  repository: 'owner/repo',
  path: 'config/.env',
  line: 3,
  commitSha: 'a'.repeat(40),
}

function post(body: unknown, headers: Record<string, string> = {}) {
  const req = new Request('http://localhost/api/leaks/import', { method: 'POST', headers, body: JSON.stringify(body) })
  return POST(req as unknown as NextRequest, { params: Promise.resolve({}) })
}

describe('POST /api/leaks/import', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.auth.mockResolvedValue({ user: { id: 'user-1', organizationId: 'org-1' } })
    mocks.usersFindFirst.mockResolvedValue({ role: 'member' })
    mocks.importLeakFindings.mockResolvedValue({ created: 1, updated: 0, keys: [] })
  })

  it('自分の組織に取り込み、結果を返す', async () => {
    const res = await post({ source: 'gitleaks', findings: [{ ...finding, repository: 'Owner/Repo.git', repositoryHost: 'github.com' }] })

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ created: 1, updated: 0, keys: [] })
    expect(mocks.importLeakFindings).toHaveBeenCalledWith({
      organizationId: 'org-1',
      actor: { actorType: 'user', actorId: 'user-1' },
      source: 'gitleaks',
      findings: [{ ...finding, repositoryHost: 'github.com' }],
    })
  })

  it.each([
    ['write', { created: 1, updated: 0, keys: [{ identifier: finding.identifier, inInventory: true }] }],
    ['leak_import', { created: 1, updated: 0, keys: [] }],
  ])('%s スコープのトークンへの応答。取り込み専用なら台帳にあるかを返さない', async (scope, expected) => {
    mocks.importLeakFindings.mockResolvedValue({
      created: 1, updated: 0, keys: [{ identifier: finding.identifier, inInventory: true }],
    })
    mocks.authenticateApiToken.mockResolvedValue({
      ok: true,
      token: { id: `tok-${scope}`, organizationId: 'org-1', userId: 'user-1', name: 'ci', scope, expiresAt: new Date() },
    })
    const res = await post(
      { source: 'gitleaks', findings: [finding] },
      { Authorization: `Bearer seiton_pat_${'a'.repeat(43)}` },
    )

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual(expected)
  })

  it.each<[string, unknown]>([
    ['キーの値らしきもの', { ...finding, identifier: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY' }],
    ['種類と ID の食い違い', { ...finding, kind: 'gcp_service_account_key' }],
    ['値を含む余分な項目', { ...finding, Secret: 'x' }],
    ['認証情報を含む URL', { ...finding, repository: 'https://user:pass@github.com/owner/repo' }],
    ['認証情報を含むホスト', { ...finding, repositoryHost: 'user:pass@github.com' }],
    ['短いコミット', { ...finding, commitSha: 'abc1234' }],
    ['NUL 文字を含むパス', { ...finding, path: 'a\0b' }],
    ['0 行目', { ...finding, line: 0 }],
  ])('%s は 400 で拒否する', async (_name, invalid) => {
    const res = await post({ source: 'gitleaks', findings: [finding, invalid] })

    expect(res.status).toBe(400)
    expect(mocks.importLeakFindings).not.toHaveBeenCalled()
  })

  it.each([0, 501])('%i 件は 400 で拒否する', async (count) => {
    expect((await post({ source: 'gitleaks', findings: Array(count).fill(finding) })).status).toBe(400)
  })
})
