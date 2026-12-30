import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => {
  // @seiton/db は読み込むときに接続先を求める。DB は使わないので、つながらない値でよい
  process.env['DATABASE_URL'] ??= 'postgresql://unused:unused@127.0.0.1:1/unused'
  return { auth: vi.fn(), userFindFirst: vi.fn(), save: vi.fn() }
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
  saveIssueRules: mocks.save,
}))

import { IssueLinkError } from '@seiton/db'
import { PUT } from './route'

const put = (rules: unknown) =>
  PUT(
    new Request('http://localhost/api/integrations/int-1/issue-rules', {
      method: 'PUT',
      body: JSON.stringify({ rules }),
    }) as unknown as NextRequest,
    { params: Promise.resolve({ id: 'int-1' }) },
  )

beforeEach(() => {
  vi.clearAllMocks()
  mocks.auth.mockResolvedValue({ user: { id: 'user-1', organizationId: 'org-1' } })
  mocks.userFindFirst.mockResolvedValue({ role: 'admin' })
})

describe('PUT /api/integrations/:id/issue-rules', () => {
  it('大文字と小文字だけが違うラベルを 1 つにまとめて保存する', async () => {
    const res = await put([
      { teamId: 'team-1', labels: ['security', 'Security', 'team:platform'] },
      { teamId: null, labels: ['triage'] },
    ])
    expect(res.status).toBe(200)
    expect(mocks.save).toHaveBeenCalledWith({
      organizationId: 'org-1',
      integrationId: 'int-1',
      rules: [
        { teamId: 'team-1', labels: ['security', 'team:platform'] },
        { teamId: null, labels: ['triage'] },
      ],
      actor: { actorType: 'user', actorId: 'user-1' },
    })
  })

  it.each([
    ['同じチームが 2 回ある', [{ teamId: 't', labels: ['a'] }, { teamId: 't', labels: ['b'] }]],
    ['チームのない設定が 2 つある', [{ teamId: null, labels: ['a'] }, { teamId: null, labels: ['b'] }]],
    ['ラベルがない', [{ teamId: 't', labels: [] }]],
    ['ラベルが長すぎる', [{ teamId: 't', labels: ['a'.repeat(51)] }]],
    ['知らない項目がある', [{ teamId: 't', labels: ['a'], repository: 'x/y' }]],
  ])('%sと、保存せず 400 を返す', async (_, rules) => {
    expect((await put(rules)).status).toBe(400)
    expect(mocks.save).not.toHaveBeenCalled()
  })

  it('接続を変更する権限がなければ 403', async () => {
    mocks.userFindFirst.mockResolvedValue({ role: 'member' })
    expect((await put([])).status).toBe(403)
    expect(mocks.save).not.toHaveBeenCalled()
  })

  it('保存できない理由を返す', async () => {
    mocks.save.mockRejectedValue(new IssueLinkError('チームが見つかりません', 'NOT_FOUND'))
    const res = await put([{ teamId: 't', labels: ['a'] }])
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'チームが見つかりません' })
  })
})
