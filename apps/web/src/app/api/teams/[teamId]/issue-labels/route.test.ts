import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => {
  // @seiton/db は読み込むときに接続先を求める。DB は使わないので、つながらない値でよい
  process.env['DATABASE_URL'] ??= 'postgresql://unused:unused@127.0.0.1:1/unused'
  return { auth: vi.fn(), userFindFirst: vi.fn(), saveTeam: vi.fn(), saveDefault: vi.fn() }
})

vi.mock('@/lib/auth', () => ({ auth: mocks.auth }))
vi.mock('@seiton/db', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@seiton/db')>()),
  db: {
    query: {
      organizations: { findFirst: vi.fn().mockResolvedValue({ id: 'org-1' }) },
      users: { findFirst: mocks.userFindFirst },
    },
  },
  saveTeamIssueLabels: mocks.saveTeam,
  saveDefaultIssueLabels: mocks.saveDefault,
}))

import { TeamServiceError } from '@seiton/db'
import { PUT as putDefault } from '../../../integrations/[id]/issue-labels/route'
import { PUT as putTeam } from './route'

const request = (labels: unknown) =>
  new Request('http://localhost/', { method: 'PUT', body: JSON.stringify({ labels }) }) as unknown as NextRequest
const saveTeam = (labels: unknown) => putTeam(request(labels), { params: Promise.resolve({ teamId: 'team-1' }) })
const saveDefault = (labels: unknown) => putDefault(request(labels), { params: Promise.resolve({ id: 'int-1' }) })
const actor = { actorType: 'user', actorId: 'user-1' }

beforeEach(() => {
  vi.clearAllMocks()
  mocks.auth.mockResolvedValue({ user: { id: 'user-1', organizationId: 'org-1' } })
  mocks.userFindFirst.mockResolvedValue({ role: 'member' })
})

describe('Issue のラベルの保存', () => {
  it('チームのラベルは、大文字と小文字だけの違いをまとめ、本人のロールを添えてサービスに渡す', async () => {
    expect((await saveTeam(['security', 'Security', 'team:platform'])).status).toBe(200)
    expect(mocks.saveTeam).toHaveBeenCalledWith({
      teamId: 'team-1', organizationId: 'org-1', role: 'member', labels: ['security', 'team:platform'], actor,
    })
  })

  it('チームのラベルを変更できるかは、サービスの判定に従う', async () => {
    mocks.saveTeam.mockRejectedValue(new TeamServiceError('権限がありません', 'FORBIDDEN'))
    expect((await saveTeam(['a'])).status).toBe(403)
  })

  it('保存できないラベルは、保存せず 400 を返す', async () => {
    expect((await saveTeam(['a'.repeat(51)])).status).toBe(400)
    expect(mocks.saveTeam).not.toHaveBeenCalled()
  })

  it('既定のラベルは、接続を変更できる人だけが変えられる', async () => {
    expect((await saveDefault(['a'])).status).toBe(403)
    expect(mocks.saveDefault).not.toHaveBeenCalled()

    mocks.userFindFirst.mockResolvedValue({ role: 'admin' })
    expect((await saveDefault(['a'])).status).toBe(200)
    expect(mocks.saveDefault).toHaveBeenCalledWith({ organizationId: 'org-1', integrationId: 'int-1', labels: ['a'], actor })
  })
})
